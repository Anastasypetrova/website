/**
 * What one run does (every 15 minutes), in order:
 *
 *   1. publish, if it is past 19:00 and today's post is not out yet
 *   2. keep the Threads token alive
 *   3. find voice messages in the channel it has not seen, oldest first
 *   4. turn a few of them into posts (or decide there is no finished thought)
 *   5. write a few older posts again if the style rules changed since
 *   6. make sure the next post is chosen and Anastasia has seen it
 *
 * Each step is wrapped on its own: a channel page that fails to load must not
 * cost the day's publication, and a broken model must not stop the queue from
 * being shown.
 */
import { config, type Config, type Env } from './env';
import {
  acquireLock, counts, ensureSchema, getPost, getState, insertFound, listPosts, nextQueued, pendingWork,
  releaseLock, rememberPreview, reworkCandidates, setParts, setState, updatePost, type Post, type Status,
} from './db';
import { fetchAfter, fetchPost, isOwnSource, type ChannelPost } from './channel';
import { packParts, SetupError, transcribe, write } from './openai';
import { STYLE_VERSION, noDashes } from './style';
import { currentToken, keepTokenAlive, publishChain, tokenAtRisk } from './threads';
import { dropButtons, esc, send, type Button } from './telegram';
import { addDays, humanDay, local, ruDate, slotDay } from './time';

const ALERT_EVERY_MS = 6 * 3600 * 1000;
const MAX_TRIES = 3;
const PAGES_PER_RUN = 3;
/** Older posts written again per run; no audio involved, so more than BATCH. */
const REWORK_PER_RUN = 5; // keeps a run well under Cloudflare's 50 outside requests

export async function tick(env: Env, now: Date): Promise<void> {
  const cfg = config(env);
  const db = env.DB;
  await ensureSchema(db);
  if (!(await acquireLock(db, now.getTime(), 12 * 60 * 1000))) return;
  try {
    await step(db, cfg, now, 'publish', () => maybePublish(db, cfg, now));
    await step(db, cfg, now, 'token', async () => {
      const err = await keepTokenAlive(db, cfg, now);
      if (err && (await tokenAtRisk(db, now))) {
        throw new Error(`Не получается продлить доступ к Threads, скоро он закончится. Нужен новый токен (как в инструкции, шаг про Threads). Ошибка: ${err}`);
      }
    });
    await step(db, cfg, now, 'rewrite', () => finishPendingRewrite(db, cfg, now));
    await step(db, cfg, now, 'discover', () => discover(db, cfg));
    await step(db, cfg, now, 'process', () => processBatch(db, cfg));
    await step(db, cfg, now, 'pack', () => packQueue(db, cfg, now));
    await step(db, cfg, now, 'rework', () => reworkBatch(db, cfg, now));
    await step(db, cfg, now, 'preview', () => ensurePreview(db, cfg, now));
    await step(db, cfg, now, 'summary', () => archiveSummary(db, cfg, now));
  } finally {
    await releaseLock(db);
  }
}

async function step(db: D1Database, cfg: Config, now: Date, key: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[${key}]`, msg);
    await alert(db, cfg, key, msg, now);
  }
}

/** Tells Anastasia something broke — the same kind of trouble at most every 6 hours. */
export async function alert(db: D1Database, cfg: Config, key: string, msg: string, now: Date): Promise<void> {
  if (!cfg.ownerChatId) return;
  const last = await getState(db, `alert:${key}`);
  if (last && now.getTime() - Date.parse(last) < ALERT_EVERY_MS) return;
  await setState(db, `alert:${key}`, now.toISOString());
  try {
    await send(cfg, cfg.ownerChatId, `⚠️ ${esc(msg.slice(0, 1500))}`);
  } catch (e) {
    console.error('alert not delivered', e);
  }
}

// ---- 3. finding voice messages ----

export async function discover(db: D1Database, cfg: Config): Promise<void> {
  let cursor = Number((await getState(db, 'cursor')) ?? 0);
  for (let page = 0; page < PAGES_PER_RUN; page++) {
    const posts = (await fetchAfter(cfg.channel, cursor)).sort((a, b) => a.id - b.id);
    if (!posts.length) {
      await setState(db, 'caught_up', 1);
      return;
    }
    const rows = [];
    let prev: ChannelPost | null = null;
    for (const p of posts) {
      if (p.voice && isOwnSource(p.forwardedFrom, cfg.ownSources)) {
        const short = p.voice.seconds > 0 && p.voice.seconds < cfg.minSeconds;
        rows.push({
          id: p.id,
          posted_at: p.date,
          seconds: p.voice.seconds,
          caption: p.text.slice(0, 1500),
          context: (p.replyTo || nearbyText(prev, p)).slice(0, 1500),
          status: (short ? 'skipped' : 'new') as Status,
          reason: short ? 'слишком короткое' : undefined,
        });
      }
      prev = p;
    }
    await insertFound(db, rows);
    cursor = Math.max(cursor, ...posts.map((p) => p.id));
    await setState(db, 'cursor', cursor);
  }
}

/** A text post published shortly before a voice message is often what it answers. */
function nearbyText(prev: ChannelPost | null, p: ChannelPost): string {
  if (!prev || prev.voice || !prev.text) return '';
  const gap = Date.parse(p.date) - Date.parse(prev.date);
  return gap >= 0 && gap < 6 * 3600 * 1000 ? prev.text : '';
}

// ---- 4. voice message -> post ----

export async function processBatch(db: D1Database, cfg: Config): Promise<void> {
  for (const row of await pendingWork(db, cfg.batch)) {
    try {
      let transcript = row.transcript;
      if (!transcript) {
        const fresh = await fetchPost(cfg.channel, row.id);
        if (!fresh?.voice) {
          await updatePost(db, row.id, { status: 'skipped', reason: 'голосового больше нет в канале' });
          continue;
        }
        const audio = await fetch(fresh.voice.url);
        if (!audio.ok) throw new Error(`аудио не скачалось: ${audio.status}`);
        transcript = await transcribe(cfg, await audio.arrayBuffer());
        // Saved before writing, so a failure below never pays for it twice.
        await updatePost(db, row.id, { transcript });
      }
      if (transcript.length < 80) {
        await updatePost(db, row.id, { status: 'skipped', reason: 'почти нет слов' });
        continue;
      }
      await redo(db, cfg, { ...row, transcript });
    } catch (e) {
      // Wrong key or model: every message would fail the same way. Stop here,
      // charge nobody a try, and let the alert say what to fix.
      if (e instanceof SetupError) throw e;
      const tries = row.tries + 1;
      const msg = e instanceof Error ? e.message : String(e);
      await updatePost(db, row.id, { tries, error: msg, status: tries >= MAX_TRIES ? 'failed' : 'new' });
    }
  }
}

// ---- 5. the next post, shown in advance ----

export async function ensurePreview(db: D1Database, cfg: Config, now: Date): Promise<void> {
  if (!cfg.ownerChatId) return;
  const current = Number(await getState(db, 'next_id'));
  if (current) {
    const post = await getPost(db, current);
    if (post && (post.status === 'queued' || post.status === 'publishing')) return;
  }
  // A post written under older rules is written again first, and may turn
  // out to hold no finished thought after all; then the next one is tried.
  for (let i = 0; i < 3; i++) {
    const next = await nextQueued(db);
    if (!next) {
      await setState(db, 'next_id', null);
      return;
    }
    const post = await freshen(db, cfg, next);
    if (!post) continue;
    const day = slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, 'last_day'));
    // Shown first, scheduled second: a post she never saw must not go out.
    await sendPreview(db, cfg, post, day, now);
    await setState(db, 'next_id', post.id);
    await setState(db, 'next_day', day);
    return;
  }
}

const styleKey = (id: number) => `style:${id}`;

/**
 * Writes a post from its transcript under the current rules: the clean
 * thought, the chain, and whether there is a finished thought at all. Used for
 * new voice messages and for older posts once the rules change. The version
 * goes up, so buttons and replies on a preview of the old text stop working.
 */
export async function redo(db: D1Database, cfg: Config, post: Post): Promise<Post> {
  const draft = await write(cfg, { transcript: post.transcript ?? '', caption: post.caption, context: post.context, date: post.posted_at });
  const patch: Partial<Post> = draft.suitable
    ? { status: 'queued', reason: draft.reason, title: draft.title, thought: draft.thought, parts: draft.posts, version: post.version + 1, error: null }
    : { status: 'skipped', reason: draft.reason || 'нет законченной мысли', title: draft.title, thought: draft.thought || null, parts: [], error: null };
  await updatePost(db, post.id, patch);
  await setState(db, styleKey(post.id), STYLE_VERSION);
  return { ...post, ...patch };
}

/**
 * When the rules change, everything not yet out is written again from its
 * transcript, a few posts per run, the next one to be shown first. If that one
 * was already shown to her, she gets the new version straight away.
 */
export async function reworkBatch(db: D1Database, cfg: Config, now: Date): Promise<void> {
  const nextId = Number(await getState(db, 'next_id')) || 0;
  for (const post of await reworkCandidates(db, STYLE_VERSION, REWORK_PER_RUN, nextId)) {
    let updated: Post;
    try {
      updated = await redo(db, cfg, post);
    } catch (e) {
      if (e instanceof SetupError) throw e;
      // One broken post must not hold up the rest: it keeps its old text.
      await updatePost(db, post.id, { error: e instanceof Error ? e.message : String(e) });
      await setState(db, styleKey(post.id), STYLE_VERSION);
      continue;
    }
    if (post.id !== nextId || !cfg.ownerChatId) continue;
    if (updated.status === 'queued') {
      const day = (await getState(db, 'next_day')) || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, 'last_day'));
      await send(cfg, cfg.ownerChatId, '✨ Переписала следующий пост по-новому: одна чистая мысль, без лишнего. Старое превью больше не действует, вот новое:');
      await sendPreview(db, cfg, updated, day, now);
    } else {
      await setState(db, 'next_id', null);
      await send(cfg, cfg.ownerChatId, 'Следующий пост, переписанный по-новому, оказался без законченной мысли. Убрала его, сейчас пришлю другой.');
    }
  }
}

/**
 * Once: chains already in the queue that fit in fewer posts are glued
 * together, word for word. The texts stay exactly as they were checked; only
 * the cuts between posts that did not need to be there go.
 */
const PACK_KEY = 'packed_v1';

export async function packQueue(db: D1Database, cfg: Config, now: Date): Promise<void> {
  if (await getState(db, PACK_KEY)) return;
  const changed = (await listPosts(db, 'queued'))
    .map((post) => ({ post, parts: packParts(post.parts) }))
    .filter(({ post, parts }) => parts.length < post.parts.length)
    .map(({ post, parts }) => ({ ...post, parts, version: post.version + 1 }));
  await setParts(db, changed);
  await setState(db, PACK_KEY, 1);
  const nextId = Number(await getState(db, 'next_id'));
  const next = changed.find((p) => p.id === nextId);
  if (!next || !cfg.ownerChatId) return;
  const day = (await getState(db, 'next_day')) || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, 'last_day'));
  const what = next.parts.length === 1 ? 'помещается в один пост, склеила его' : `помещается в ${next.parts.length} поста, склеила лишние части`;
  await send(cfg, cfg.ownerChatId, `✂️ Следующий пост ${what}. Текст тот же, слово в слово. Старое превью больше не действует, вот новое:`);
  await sendPreview(db, cfg, next, day, now);
}

/**
 * The last check before she sees a post: written under the current rules?
 * If not, it is written again now; null if it then holds no finished thought.
 * If writing fails, the old text is shown, only without dashes.
 */
async function freshen(db: D1Database, cfg: Config, post: Post): Promise<Post | null> {
  if (Number(await getState(db, styleKey(post.id))) >= STYLE_VERSION || !post.transcript) return post;
  try {
    const updated = await redo(db, cfg, post);
    return updated.status === 'queued' ? updated : null;
  } catch (e) {
    if (e instanceof SetupError) throw e;
    console.error('freshen', e instanceof Error ? e.message : e);
    const parts = post.parts.map(noDashes);
    await updatePost(db, post.id, { parts });
    await setState(db, styleKey(post.id), STYLE_VERSION);
    return { ...post, parts };
  }
}

export async function sendPreview(db: D1Database, cfg: Config, post: Post, day: string, now: Date): Promise<void> {
  const n = post.parts.length;
  const when = `${humanDay(day, now, cfg.timezone)} в ${cfg.publishTime}`;
  const link = `https://t.me/${cfg.channel}/${post.id}`;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const head = i === 0
      ? `🗓 <b>${capitalize(when)}</b> выйдет ${n === 1 ? 'один пост' : `цепочка из ${n} постов`}\n` +
        `Из голосового от ${ruDate(post.posted_at, true)} · <a href="${link}">послушать</a>\n\n`
      : '';
    const foot = i === n - 1 ? `\n\n<i>Поправить ${n === 1 ? 'текст' : 'кусочек'} — ответь на него исправленным текстом.</i>` : '';
    const buttons: Button[][] | undefined = i === n - 1
      ? [[
          { text: '🔄 Переписать', callback_data: `rw:${post.id}:${post.version}` },
          { text: '🚫 Не публиковать', callback_data: `no:${post.id}:${post.version}` },
        ]]
      : undefined;
    const number = n === 1 ? '' : `<b>${i + 1}/${n}</b>\n`;
    last = await send(cfg, cfg.ownerChatId, `${head}${number}${esc(post.parts[i])}${foot}`, buttons);
    await rememberPreview(db, last, post.id, i, post.version);
  }
  await setState(db, 'preview_message', last);
}

// ---- 1. publishing ----

export async function maybePublish(db: D1Database, cfg: Config, now: Date): Promise<void> {
  if (!cfg.ownerChatId || !cfg.threadsToken) return;
  if ((await getState(db, 'paused')) === '1') return;
  const t = local(now, cfg.timezone);
  if (t.minutes < cfg.publishMinutes) return;
  if ((await getState(db, 'last_day')) === t.day) return;
  const nextId = Number(await getState(db, 'next_id'));
  const day = await getState(db, 'next_day');
  if (!nextId || !day || day > t.day) return;
  const post = await getPost(db, nextId);
  if (!post || (post.status !== 'queued' && post.status !== 'publishing')) return;

  const attempts = (await getState(db, 'attempt_day')) === t.day ? Number(await getState(db, 'attempt_count')) : 0;
  if (attempts >= MAX_TRIES) return;
  await setState(db, 'attempt_day', t.day);
  await setState(db, 'attempt_count', attempts + 1);

  try {
    const token = await currentToken(db, cfg);
    // The dash guard once more: a piece she corrected by hand goes out clean too.
    const out = await publishChain(cfg, token, post.parts.map(noDashes), post.threads_ids, (ids) =>
      updatePost(db, post.id, { threads_ids: ids, status: 'publishing' }),
    );
    await updatePost(db, post.id, {
      status: 'published', threads_ids: out.ids, permalink: out.permalink, published_at: now.toISOString(), error: null,
    });
    await setState(db, 'last_day', t.day);
    await setState(db, 'next_id', null);
    await setState(db, 'next_day', null);
    const preview = Number(await getState(db, 'preview_message'));
    if (preview) await dropButtons(cfg, cfg.ownerChatId, preview);
    const title = esc(post.title || 'пост');
    await send(cfg, cfg.ownerChatId, out.permalink ? `✅ Вышло в Threads: <a href="${out.permalink}">${title}</a>` : `✅ Вышло в Threads: ${title}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await updatePost(db, post.id, { error: msg });
    const last = attempts + 1 >= MAX_TRIES;
    // Its own key, so the final word is not swallowed by the 6-hour silence.
    await alert(db, cfg, last ? `publish-final:${t.day}` : 'publish',
      last
        ? `Сегодня пост в Threads так и не вышел (${MAX_TRIES} попытки). Завтра в ${cfg.publishTime} попробую снова. Ошибка: ${msg}`
        : `Не получилось опубликовать в Threads, через 15 минут попробую ещё раз. Ошибка: ${msg}`,
      now);
  }
}

// ---- «Переписать» ----

/**
 * A rewrite takes a model call, longer than Cloudflare lets a button press
 * keep working after it has answered Telegram. So the press only records the
 * wish; the rewrite runs right away if it fits, and otherwise the next run
 * finishes it.
 */
export async function rewrite(db: D1Database, cfg: Config, postId: number, version: number, now: Date): Promise<void> {
  const post = await getPost(db, postId);
  if (!post || post.version !== version || post.status !== 'queued' || !post.transcript) {
    await setState(db, 'rewrite_pending', null);
    return;
  }
  const draft = await write(cfg, { transcript: post.transcript, caption: post.caption, context: post.context, date: post.posted_at }, post.parts);
  const updated: Post = { ...post, parts: draft.posts, title: draft.title || post.title, thought: draft.thought || post.thought, version: post.version + 1 };
  await updatePost(db, post.id, { parts: updated.parts, title: updated.title, thought: updated.thought, version: updated.version });
  await setState(db, 'rewrite_pending', null);
  await setState(db, styleKey(post.id), STYLE_VERSION);
  const isNext = Number(await getState(db, 'next_id')) === post.id;
  const day = (isNext && (await getState(db, 'next_day'))) || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, 'last_day'));
  await sendPreview(db, cfg, updated, day, now);
}

async function finishPendingRewrite(db: D1Database, cfg: Config, now: Date): Promise<void> {
  const pending = await getState(db, 'rewrite_pending');
  if (!pending) return;
  const [id, version, at] = pending.split(':');
  if (now.getTime() - Number(at) < 90 * 1000) return; // the button press may still be on it
  // One more try, not an endless loop: cleared first, whatever happens next.
  await setState(db, 'rewrite_pending', null);
  try {
    await rewrite(db, cfg, Number(id), Number(version), now);
  } catch (e) {
    console.error('rewrite', e instanceof Error ? e.message : e);
    if (cfg.ownerChatId) {
      await send(cfg, cfg.ownerChatId, 'Не получилось переписать, пост остался прежним. /next покажет его снова с кнопками.');
    }
  }
}

// ---- reports ----

async function archiveSummary(db: D1Database, cfg: Config, now: Date): Promise<void> {
  if (!cfg.ownerChatId || (await getState(db, 'summary_sent'))) return;
  if ((await getState(db, 'caught_up')) !== '1') return;
  const c = await counts(db);
  if (c.new > 0) return;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const ready = c.queued + c.publishing + c.published;
  const until = ruDate(addDays(local(now, cfg.timezone).day, c.queued), true);
  await send(
    cfg,
    cfg.ownerChatId,
    `🎉 Разобрала весь архив канала.\n\nГолосовых: ${total}. Из них получилось постов для Threads: <b>${ready}</b>. ` +
      `Остальные — анонсы, приветствия, короткие ответы или незаконченные мысли, их видно на странице /bank.\n\n` +
      `Готовых постов хватит примерно до <b>${until}</b>. Новые голосовые я подхватываю сама и ставлю в конец очереди.`,
  );
  await setState(db, 'summary_sent', 1);
}

export async function statusText(db: D1Database, cfg: Config, now: Date): Promise<string> {
  const c = await counts(db);
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const today = local(now, cfg.timezone).day;
  const lines = ['📊 <b>Как дела у бота</b>', ''];
  lines.push(`Голосовых в канале нашла: ${total}`);
  lines.push(`Ещё разбираю: ${c.new}${(await getState(db, 'caught_up')) === '1' ? '' : ' (и продолжаю искать в архиве)'}`);
  lines.push(`Готовых постов в очереди: <b>${c.queued}</b>${c.queued ? ` — хватит примерно до ${ruDate(addDays(today, c.queued), true)}` : ''}`);
  lines.push(`Уже вышло в Threads: ${c.published}`);
  lines.push(`Пропущено (нет законченной мысли): ${c.skipped}`);
  if (c.rejected) lines.push(`Ты убрала: ${c.rejected}`);
  if (c.failed) lines.push(`Не получилось разобрать: ${c.failed}`);
  lines.push('');
  const nextDay = await getState(db, 'next_day');
  lines.push(nextDay ? `Следующий пост выйдет ${humanDay(nextDay, now, cfg.timezone)} в ${cfg.publishTime}.` : 'Следующего поста пока нет.');
  if ((await getState(db, 'paused')) === '1') lines.push('⏸ Публикация на паузе. Продолжить — /resume');
  const expires = await getState(db, 'threads_token_expires');
  if (expires) lines.push(`Доступ к Threads продлён до ${ruDate(expires.slice(0, 10), true)} (продлеваю сама).`);
  return lines.join('\n');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
