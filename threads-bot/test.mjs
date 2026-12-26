/* Runs the bot against a pretend channel, OpenAI, Telegram, Threads and D1.
   Nothing leaves the machine and no keys are needed:  npm test  */
import { build } from 'esbuild';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
await build({
  stdin: {
    contents: `export { default } from './src/index.ts';
      export * as time from './src/time.ts';
      export * as openai from './src/openai.ts';
      export * as channel from './src/channel.ts';
      export * as env from './src/env.ts';
      export * as bot from './src/bot.ts';
      export * as style from './src/style.ts';`,
    resolveDir: here,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  outfile: here + 'dist/test-bundle.mjs',
  logLevel: 'silent',
});
const mod = await import('./dist/test-bundle.mjs?' + Date.now());
const worker = mod.default;

let n = 0;
const ok = (name) => console.log('  ✓ ' + name) || n++;

// ---------------------------------------------------------------- fake D1

function fakeD1() {
  const sql = new DatabaseSync(':memory:');
  const stmt = (q, args = []) => ({
    bind: (...a) => stmt(q, a),
    first: async () => sql.prepare(q).get(...args) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...args) }),
    run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...args).changes) } }),
  });
  return { prepare: (q) => stmt(q), batch: async (list) => Promise.all(list.map((s) => s.run())), sql };
}
const row = (db, id) => db.sql.prepare('SELECT * FROM posts WHERE id = ?').get(id);
const state = (db, key) => db.sql.prepare('SELECT value FROM state WHERE key = ?').get(key)?.value ?? null;

// ---------------------------------------------------------------- fake channel

const channel = [
  { id: 11, date: '2024-12-26T08:59:14+00:00', voice: 103, text: 'Ум слишком много на себя берёт' },
  { id: 12, date: '2024-12-26T10:00:00+00:00', text: 'Вопрос из чата: как перестать тревожиться?' },
  { id: 13, date: '2024-12-26T11:00:00+00:00', voice: 60 },
  { id: 14, date: '2024-12-27T09:00:00+00:00', voice: 15 },
  { id: 15, date: '2024-12-27T10:00:00+00:00', voice: 80, from: 'Lina Nikolaieva' },
  { id: 16, date: '2024-12-28T10:00:00+00:00', voice: 70, from: 'Samadhi Club' },
  { id: 17, date: '2024-12-29T10:00:00+00:00', voice: 90, reply: 'Как найти своё дело?' },
  { id: 18, date: '2024-12-30T10:00:00+00:00', voice: 50, text: 'Про расслабление &amp; покой' },
];
const transcripts = {
  11: 'Ребят, ум слишком много на себя берёт. Мы включаем его тогда, когда он не нужен. Попробуйте заметить это сегодня.',
  13: 'Тревога — это ум, который бежит в будущее. Вернитесь в тело, в дыхание, и тревоги становится меньше. Это работает.',
  16: 'АНОНС. Всем привет, через двадцать минут эфир в клубе, приходите, будет интересно, жду вас всех.',
  17: 'Своё дело находится через действие, а не через размышления. Начните с маленького шага и смотрите, где оживаете.',
  18: 'Расслабление — это не лень. Это состояние, в котором энергия наконец перестаёт утекать в напряжение и контроль.',
  19: 'Новая мысль про состояние: состояние первично, обстоятельства подтягиваются за ним. Проверьте на себе в эту неделю.',
};

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function postHtml(p) {
  const fwd = p.from
    ? `<div class="tgme_widget_message_forwarded_from accent_color">Forwarded from&nbsp;<a class="tgme_widget_message_forwarded_from_name" href="https://t.me/x"><span dir="auto">${p.from}</span></a></div>`
    : '';
  const reply = p.reply
    ? `<a class="tgme_widget_message_reply user-color-default" href="https://t.me/into_samadhi/1"><div class="tgme_widget_message_author accent_color"><span class="tgme_widget_message_author_name" dir="auto">Энергия и состояние</span></div><div class="tgme_widget_message_text js-message_reply_text" dir="auto">${p.reply}</div></a>`
    : '';
  const voice = p.voice
    ? `<a class="tgme_widget_message_voice_player js-message_voice_player" href="https://t.me/into_samadhi/${p.id}"><audio class="tgme_widget_message_voice js-message_voice" src="https://cdn4.telesco.pe/file/v${p.id}.ogg?token=abc&amp;x=1" data-ogg width="100%" data-waveform="1,2,3"></audio><div class="tgme_widget_message_voice_wrap"><time class="tgme_widget_message_voice_duration js-message_voice_duration">${fmt(p.voice)}</time></div></a>`
    : '';
  const text = p.text ? `<div class="tgme_widget_message_text js-message_text" dir="auto">${p.text}<br/><i class="emoji" style=""><b>🙏</b></i></div>` : '';
  return `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="into_samadhi/${p.id}" data-view="x"><div class="tgme_widget_message_bubble">${fwd}${reply}${voice}${text}<div class="tgme_widget_message_footer"><a class="tgme_widget_message_date" href="https://t.me/into_samadhi/${p.id}"><time datetime="${p.date}" class="time">10:00</time></a></div></div></div></div>`;
}

// ---------------------------------------------------------------- fake services

const calls = { tme: 0, audio: 0, transcribe: [], write: [], check: [], tg: [], threads: [] };
let msgId = 100;
let openaiDown = false;
let threadsFailPublishAt = 0; // fail the Nth threads_publish call from now
let writer = null; // optional override: (userText, messages) => object
let checker = null; // optional override for the meaning check: (userText) => object
let threadsPublishes = 0;
let threadsBlocked = false; // Meta's "API access blocked" on everything that publishes
const BLOCKED = { error: { message: 'API access blocked.', type: 'OAuthException', code: 200, fbtrace_id: 'AbC123' } };
let containers = 0;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (input, init = {}) => {
  const req = new Request(input, init);
  const url = new URL(req.url);

  if (url.host === 't.me') {
    calls.tme++;
    if (url.pathname === '/s/into_samadhi') {
      const after = Number(url.searchParams.get('after'));
      const page = channel.filter((p) => p.id > after).slice(0, 20);
      return new Response(`<html><body>${page.map(postHtml).join('')}</body></html>`);
    }
    const m = url.pathname.match(/^\/into_samadhi\/(\d+)$/);
    const p = m && channel.find((x) => x.id === Number(m[1]));
    return new Response(p ? postHtml(p) : '<html></html>');
  }
  if (url.host === 'cdn4.telesco.pe') {
    calls.audio++;
    assert.equal(url.searchParams.get('x'), '1', 'audio link must be unescaped');
    return new Response('voice-' + url.pathname.match(/v(\d+)\.ogg/)[1]);
  }
  if (url.host === 'api.openai.com') {
    assert.equal(req.headers.get('authorization'), 'Bearer sk-test');
    if (openaiDown) return json({ error: { message: 'Incorrect API key provided' } }, 401);
    if (url.pathname === '/v1/models') return json({ data: [{ id: 'gpt-4o-transcribe' }, { id: 'gpt-4.1' }, { id: 'whisper-1' }] });
    if (url.pathname === '/v1/audio/transcriptions') {
      const form = await req.formData();
      const id = (await form.get('file').text()).replace('voice-', '');
      calls.transcribe.push({ id: Number(id), model: form.get('model'), language: form.get('language') });
      return json({ text: transcripts[id] });
    }
    if (url.pathname === '/v1/chat/completions') {
      const body = await req.json();
      const user = body.messages[1].content;
      if (body.messages[0].content.startsWith('ПРОВЕРКА СМЫСЛА')) {
        calls.check.push(body);
        const verdict = checker ? checker(user) : { ok: true, issues: [] };
        return json({ choices: [{ message: { content: JSON.stringify(verdict) } }] });
      }
      calls.write.push(body);
      const out = writer ? writer(user, body.messages) : defaultWriter(user);
      return json({ choices: [{ message: { content: JSON.stringify(out) } }] });
    }
  }
  if (url.host === 'api.telegram.org') {
    const method = url.pathname.split('/').pop();
    const body = await req.json();
    calls.tg.push({ method, body });
    if (method === 'getMe') return json({ ok: true, result: { username: 'samadhi_threads_bot' } });
    if (method === 'sendMessage') return json({ ok: true, result: { message_id: ++msgId } });
    return json({ ok: true, result: true });
  }
  if (url.host === 'graph.threads.net') {
    const params = Object.fromEntries(url.searchParams);
    const body = req.method === 'POST' ? Object.fromEntries(new URLSearchParams(await req.text())) : {};
    const all = { ...params, ...body };
    calls.threads.push({ method: req.method, path: url.pathname, ...all });
    if (url.pathname === '/refresh_access_token') return json({ access_token: 'refreshed-1', token_type: 'bearer', expires_in: 5184000 });
    if (url.pathname === '/access_token') return json({ access_token: 'long-1', token_type: 'bearer', expires_in: 5184000 });
    if (url.pathname === '/v1.0/me') return json({ id: '777', username: 'anastasy' });
    if (url.pathname === '/v1.0/777/threads_publishing_limit') {
      return threadsBlocked ? json(BLOCKED, 400) : json({ data: [{ quota_usage: 1, config: { quota_total: 250, quota_duration: 86400 } }] });
    }
    if (url.pathname === '/v1.0/777/threads') return threadsBlocked ? json(BLOCKED, 400) : json({ id: 'c' + ++containers });
    if (url.pathname === '/v1.0/777/threads_publish') {
      threadsPublishes++;
      if (threadsFailPublishAt && threadsPublishes === threadsFailPublishAt) {
        return json({ error: { message: 'Temporary error', code: 2 } }, 500);
      }
      return json({ id: 'm' + all.creation_id.slice(1) });
    }
    if (/^\/v1\.0\/c\d+$/.test(url.pathname)) return json({ status: 'FINISHED', id: url.pathname.slice(6) });
    if (/^\/v1\.0\/m\d+$/.test(url.pathname)) return json({ permalink: `https://www.threads.net/@anastasy/post/${url.pathname.slice(6)}` });
  }
  throw new Error('unexpected request to ' + req.url);
};

/**
 * A thought long enough for two posts: each half of the transcript plus a
 * paragraph of filler, so the two do not fit in one post together.
 */
const FILL = 'Тут мысль идёт дальше, её словами. '.repeat(7).trim();
const long = (text) => `${text}\n\n${FILL}`;

/** Splits the transcript into two long pieces; says "no" to announcements. */
function defaultWriter(user) {
  const transcript = user.split('РАСШИФРОВКА:\n')[1].split('\n\nПРОШЛАЯ ВЕРСИЯ')[0];
  if (transcript.startsWith('АНОНС')) return { suitable: false, reason: 'анонс эфира', title: '', posts: [] };
  const sentences = transcript.split(/(?<=\.)\s+/);
  const half = Math.ceil(sentences.length / 2);
  const rewrite = user.includes('ПРОШЛАЯ ВЕРСИЯ');
  return {
    suitable: true,
    reason: 'цельная мысль',
    title: rewrite ? 'Новая версия' : 'Тема ' + transcript.slice(0, 12),
    thought: 'Мысль: ' + transcript,
    posts: [long(sentences.slice(0, half).join(' ')) + (rewrite ? ' (по-другому)' : ''), long(sentences.slice(half).join(' '))],
  };
}

// ---------------------------------------------------------------- harness

const OWNER = '5550001';
function makeEnv(over = {}) {
  return {
    DB: fakeD1(),
    OPENAI_API_KEY: ' sk-test\n',
    TELEGRAM_BOT_TOKEN: '123:bot',
    OWNER_CHAT_ID: OWNER,
    THREADS_TOKEN: 'short-token',
    ...over,
  };
}
let env = makeEnv();
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const settle = async () => { while (pending.length) await Promise.all(pending.splice(0)); };
/** Moscow is UTC+3 all year. */
const msk = (day, hm) => new Date(`${day}T${hm}:00+03:00`);
const run = async (at) => { await worker.scheduled({ scheduledTime: at.getTime() }, env, ctx); await settle(); };
const call = (path, init) => worker.fetch(new Request('https://bot.test' + path, init), env, ctx);
const webhookKey = await mod.env.derivedKey(mod.env.config(env), 'webhook');
const viaWebhook = (u, key) =>
  call('/telegram', { method: 'POST', body: JSON.stringify(u), headers: { 'x-telegram-bot-api-secret-token': key } });
/** What Telegram would deliver, handled at a chosen moment rather than the real "now". */
let clock = msk('2026-12-11', '20:00');
const update = async (u) => {
  await mod.bot.handleUpdate(env, u, 'https://bot.test', ctx.waitUntil, clock);
  await settle();
};
const say = (text, chat = OWNER, replyTo) =>
  update({ message: { message_id: 1, chat: { id: Number(chat) }, text, ...(replyTo ? { reply_to_message: { message_id: replyTo } } : {}) } });
const press = (data, messageId = 1) =>
  update({ callback_query: { id: 'cb', data, message: { message_id: messageId, chat: { id: Number(OWNER) } } } });
const sent = () => calls.tg.filter((c) => c.method === 'sendMessage');
const lastSent = () => sent().at(-1)?.body.text ?? '';
const reset = () => { calls.tg = []; calls.threads = []; calls.transcribe = []; calls.write = []; calls.check = []; };

// ================================================================= tests

console.log('Части по отдельности');
{
  const { slotDay, local } = mod.time;
  assert.equal(slotDay(msk('2026-12-11', '16:59'), 'Europe/Moscow', 19 * 60, null), '2026-12-11');
  assert.equal(slotDay(msk('2026-12-11', '17:01'), 'Europe/Moscow', 19 * 60, null), '2026-12-12');
  assert.equal(slotDay(msk('2026-12-11', '10:00'), 'Europe/Moscow', 19 * 60, '2026-12-11'), '2026-12-12');
  assert.deepEqual(local(new Date('2026-12-11T22:30:00Z'), 'Europe/Moscow'), { day: '2026-12-12', minutes: 90 });
  ok('день публикации считается по Москве, с запасом в 2 часа на просмотр');

  const long = 'Это первое предложение про ум и тело, оно довольно длинное. '.repeat(14).trim();
  const pieces = mod.openai.fitParts([long]);
  assert.ok(pieces.length >= 2 && pieces.every((p) => p.length <= 480 && p.endsWith('.')));
  assert.equal(mod.openai.problems([]), 'в цепочке 0 постов, а нужно от 1 до 4');
  assert.equal(mod.openai.problems(['a']), '');
  ok('слишком длинный кусок режется по концам предложений');

  const { packParts } = mod.openai;
  assert.deepEqual(packParts(['Крючок.', 'Мысль целиком.', 'Вывод.']), ['Крючок.\n\nМысль целиком.\n\nВывод.']);
  const big = 'Длинная часть мысли. '.repeat(15).trim(); // 314 знаков
  assert.deepEqual(packParts(['Крючок.', big, big, 'Вывод.']), ['Крючок.\n\n' + big, big + '\n\nВывод.']);
  assert.ok(packParts(['Крючок.', big, big, 'Вывод.']).every((p) => p.length <= 480));
  ok('то, что помещается в один пост, не режется на цепочку: соседние куски склеиваются слово в слово');

  const [p] = mod.channel.parsePage(postHtml({ id: 5, date: '2025-01-01T00:00:00Z', voice: 75, text: 'Про &quot;ум&quot;', reply: 'Вопрос?', from: 'Samadhi Club' }), 'into_samadhi');
  assert.deepEqual(
    { id: p.id, text: p.text, replyTo: p.replyTo, seconds: p.voice.seconds, from: p.forwardedFrom },
    { id: 5, text: 'Про "ум"\n🙏', replyTo: 'Вопрос?', seconds: 75, from: 'Samadhi Club' },
  );
  assert.ok(mod.channel.isOwnSource('Чат💬 Энергия и Состояние', ['Чат💬 Энергия и Состояние']));
  assert.ok(mod.channel.isOwnSource('', []));
  assert.ok(!mod.channel.isOwnSource('Lina Nikolaieva', ['Samadhi Club']));
  ok('страница канала разбирается: подпись, вопрос, длительность, от кого переслано');
}

console.log('Страницы воркера');
{
  const res = await call('/');
  const body = await res.text();
  assert.ok(!body.includes('sk-test') && !body.includes('123:bot') && !body.includes('short-token'));
  assert.equal(JSON.parse(body).secrets.OPENAI_API_KEY, 7);
  ok('/ показывает длины секретов, но не сами секреты');

  reset();
  const setup = await (await call('/setup')).text();
  const hook = calls.tg.find((c) => c.method === 'setWebhook');
  assert.equal(hook.body.url, 'https://bot.test/telegram');
  assert.equal(hook.body.secret_token, webhookKey);
  assert.ok(!setup.includes('❌'), setup);
  assert.ok(setup.includes('@samadhi_threads_bot') && setup.includes('@anastasy'));
  assert.ok(setup.includes('публиковать можно (за сутки использовано 1 из 250)'));
  assert.equal(calls.threads.filter((c) => c.path.endsWith('/threads') || c.path.endsWith('/threads_publish')).length, 0);
  ok('/setup подключает бота и проверяет все сервисы, ничего не публикуя');

  threadsBlocked = true;
  const blocked = await (await call('/setup')).text();
  threadsBlocked = false;
  assert.ok(blocked.includes('❌ Threads не даёт публиковать. Threads 400 (проверка права публиковать): API access blocked. [code 200, type OAuthException, fbtrace_id AbC123]'), blocked);
  ok('/setup отдельно проверяет право публиковать и показывает код ошибки Meta');

  assert.equal((await call('/bank')).status, 404);
  assert.equal((await call('/bank?key=nope')).status, 404);
  reset();
  assert.equal((await viaWebhook({ message: { chat: { id: Number(OWNER) }, text: '/status' } }, 'wrong')).status, 403);
  assert.equal(sent().length, 0);
  assert.equal((await viaWebhook({ message: { message_id: 1, chat: { id: Number(OWNER) }, text: '/help' } }, webhookKey)).status, 200);
  assert.equal(sent().length, 1);
  ok('страница с постами и вебхук закрыты без ключа');
}

console.log('Первый прогон: архив канала');
{
  reset();
  await run(msk('2026-12-11', '10:00'));
  const ids = db().sql.prepare('SELECT id, status FROM posts ORDER BY id').all().map((r) => `${r.id}:${r.status}`);
  assert.deepEqual(ids, ['11:queued', '13:queued', '14:skipped', '16:skipped', '17:queued', '18:new']);
  ok('голосовые найдены по порядку; чужое пересланное (15) не взято, своё из клуба (16) взято');

  assert.deepEqual(calls.transcribe.map((t) => t.id), [11, 13, 16, 17]);
  assert.equal(calls.transcribe[0].model, 'gpt-4o-transcribe');
  assert.equal(calls.transcribe[0].language, 'ru');
  assert.equal(row(env.DB, 14).reason, 'слишком короткое');
  assert.equal(row(env.DB, 16).reason, 'анонс эфира');
  assert.equal(row(env.DB, 11).thought, 'Мысль: ' + transcripts[11]);
  assert.equal(row(env.DB, 16).thought, null);
  ok('за раз разбирается 4 голосовых; короткое пропущено без оплаты расшифровки, анонс отсеян');

  const asked = (id) => calls.write.find((w) => w.messages[1].content.includes(transcripts[id])).messages[1].content;
  assert.ok(asked(11).includes('Подпись (её слова): Ум слишком много на себя берёт'));
  assert.ok(asked(13).includes('Контекст') && asked(13).includes('как перестать тревожиться?'));
  assert.ok(asked(17).includes('Как найти своё дело?'));
  assert.ok(calls.write.every((w) => w.model === 'gpt-4.1' && w.response_format.type === 'json_object' && !('temperature' in w)));
  ok('модель получает подпись, вопрос из ответа и пост перед голосовым');

  const preview = sent().filter((m) => m.body.chat_id === OWNER);
  assert.equal(preview.length, 2);
  assert.ok(preview[0].body.text.startsWith('🗓 <b>Сегодня в 19:00</b> выйдет цепочка из 2 постов'));
  assert.ok(preview[0].body.text.includes('https://t.me/into_samadhi/11'));
  assert.ok(preview[0].body.text.includes('26 декабря 2024'));
  assert.deepEqual(preview[1].body.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['rw:11:1', 'no:11:1']);
  assert.equal(state(env.DB, 'next_id'), '11');
  ok('первый готовый пост сразу показан тебе, с кнопками и ссылкой на голосовое');

  assert.equal(calls.threads.filter((c) => c.path === '/refresh_access_token').length, 1);
  assert.equal(state(env.DB, 'threads_token'), 'refreshed-1');
  ok('доступ к Threads продлевается сам');
}

console.log('Второй прогон: архив дочитан');
{
  reset();
  await run(msk('2026-12-11', '12:00'));
  assert.equal(row(env.DB, 18).status, 'queued');
  assert.equal(state(env.DB, 'caught_up'), '1');
  assert.equal(sent().length, 1);
  assert.ok(lastSent().includes('Разобрала весь архив') && lastSent().includes('Голосовых: 6') && lastSent().includes('<b>4</b>'));
  assert.equal(calls.threads.filter((c) => c.path === '/refresh_access_token').length, 0);
  ok('когда архив разобран, приходит итог, и превью не повторяется');
}

console.log('Публикация');
{
  reset();
  await run(msk('2026-12-11', '18:45'));
  assert.equal(calls.threads.length, 0);
  ok('до 19:00 ничего не публикуется');

  await run(msk('2026-12-11', '19:00'));
  const creates = calls.threads.filter((c) => c.path === '/v1.0/777/threads');
  assert.equal(creates.length, 2);
  assert.equal(creates[0].media_type, 'TEXT');
  assert.ok(!('reply_to_id' in creates[0]));
  assert.equal(creates[1].reply_to_id, 'm1');
  assert.ok(creates.every((c) => c.access_token === 'refreshed-1'));
  assert.equal(creates[0].text, JSON.parse(row(env.DB, 11).parts)[0]);
  const r = row(env.DB, 11);
  assert.equal(r.status, 'published');
  assert.equal(r.permalink, 'https://www.threads.net/@anastasy/post/m1');
  assert.deepEqual(JSON.parse(r.threads_ids), ['m1', 'm2']);
  ok('в 19:00 выходит цепочка: второй пост — ответ на первый');

  const texts = sent().map((m) => m.body.text);
  assert.ok(texts[0].includes('✅ Вышло в Threads') && texts[0].includes('post/m1'));
  assert.ok(texts[1].startsWith('🗓 <b>Завтра в 19:00</b>'));
  assert.equal(state(env.DB, 'next_id'), '13');
  assert.ok(calls.tg.some((c) => c.method === 'editMessageReplyMarkup'));
  ok('после публикации приходит ссылка и превью следующего поста на завтра');

  reset();
  await run(msk('2026-12-11', '19:15'));
  await run(msk('2026-12-11', '23:45'));
  assert.equal(calls.threads.filter((c) => c.path.endsWith('/threads')).length, 0);
  ok('второй раз за день не публикуется');
}

console.log('Ты в Telegram');
{
  reset();
  await say('/start', '999');
  assert.equal(sent().length, 1);
  assert.ok(lastSent().includes('<code>999</code>'));
  await say('/status', '999');
  await say('/pause', '999');
  assert.equal(sent().length, 1);
  assert.equal(state(env.DB, 'paused'), null);
  ok('чужому человеку бот только называет его ID и больше ничего не делает');

  reset();
  await say('/status');
  assert.ok(lastSent().includes('Готовых постов в очереди: <b>3</b>'));
  assert.ok(lastSent().includes('Уже вышло в Threads: 1'));
  assert.ok(lastSent().includes('Следующий пост выйдет завтра в 19:00'));
  ok('/status рассказывает, сколько готово и когда следующий');

  // Correct a piece by replying to it.
  await say('/next');
  const pieces = sent().slice(-2);
  const secondPieceId = msgId; // the last message sent is the second piece
  assert.ok(pieces[0].body.text.includes('<b>1/2</b>'));
  await say('Тревоге нужно будущее. А жизнь всегда здесь.', OWNER, secondPieceId);
  assert.deepEqual(JSON.parse(row(env.DB, 13).parts)[1], 'Тревоге нужно будущее. А жизнь всегда здесь.');
  assert.ok(lastSent().startsWith('✍️ Поправила кусочек 2/2'));
  await say('я'.repeat(600), OWNER, secondPieceId);
  assert.ok(lastSent().includes('600 знаков'));
  assert.deepEqual(JSON.parse(row(env.DB, 13).parts)[1], 'Тревоге нужно будущее. А жизнь всегда здесь.');
  ok('ответ на кусочек поста заменяет его; слишком длинный — не принимается');

  reset();
  await press('rw:13:1', secondPieceId);
  const r13 = row(env.DB, 13);
  assert.equal(r13.version, 2);
  assert.ok(JSON.parse(r13.parts)[0].endsWith('(по-другому)'));
  assert.ok(calls.write[0].messages[1].content.includes('ПРОШЛАЯ ВЕРСИЯ'));
  assert.ok(calls.write[0].messages[1].content.includes('Тревоге нужно будущее'));
  assert.ok(sent().some((m) => m.body.text.startsWith('🔄 Переписываю')));
  assert.ok(sent().some((m) => m.body.text.includes('🗓 <b>Завтра в 19:00</b>')));
  assert.equal(state(env.DB, 'rewrite_pending'), null);
  ok('«Переписать» присылает новую версию, с учётом старой');

  // A rewrite that times out after the button press is finished by the next run, once.
  reset();
  writer = () => { throw new Error('model down'); };
  await press('rw:13:2', 0);
  assert.equal(state(env.DB, 'rewrite_pending').split(':').slice(0, 2).join(':'), '13:2');
  writer = null;
  await run(new Date(clock.getTime() + 5 * 60 * 1000));
  assert.equal(row(env.DB, 13).version, 3);
  assert.equal(state(env.DB, 'rewrite_pending'), null);
  writer = () => { throw new Error('model down'); };
  await press('rw:13:3', 0);
  await run(new Date(clock.getTime() + 5 * 60 * 1000));
  writer = null;
  assert.equal(state(env.DB, 'rewrite_pending'), null);
  assert.ok(lastSent().startsWith('Не получилось переписать'));
  await run(new Date(clock.getTime() + 20 * 60 * 1000));
  assert.ok(lastSent().startsWith('Не получилось переписать'));
  ok('«Переписать», не успевшее за минуту, доделывается следующим прогоном — один раз');

  reset();
  await say('старый текст', OWNER, secondPieceId);
  assert.ok(lastSent().includes('старая версия'));
  await press('no:13:1');
  assert.equal(row(env.DB, 13).status, 'queued');
  assert.ok(calls.tg.some((c) => c.method === 'answerCallbackQuery' && c.body.text === 'Это уже неактуально'));
  ok('кнопки и ответы на старую версию не срабатывают');

  reset();
  await press('no:13:3', 0);
  assert.equal(row(env.DB, 13).status, 'rejected');
  assert.equal(state(env.DB, 'next_id'), '17');
  assert.ok(sent().some((m) => m.body.text.startsWith('🚫 Убрала')));
  assert.ok(sent().some((m) => m.body.text.includes('https://t.me/into_samadhi/17')));
  ok('«Не публиковать» убирает пост и сразу показывает следующий');
}

console.log('Пауза');
{
  reset();
  await say('/pause');
  await run(msk('2026-12-12', '19:00'));
  clock = msk('2026-12-12', '19:05');
  assert.equal(calls.threads.filter((c) => c.path.endsWith('/threads')).length, 0);
  await say('/resume');
  assert.ok(lastSent().includes('в ближайшие 15 минут'), lastSent());
  await run(msk('2026-12-12', '19:15'));
  assert.equal(row(env.DB, 17).status, 'published');
  ok('на паузе ничего не выходит; после /resume — выходит');
}

console.log('Сбои');
{
  // A chain broken in the middle is finished, not started over.
  reset();
  threadsFailPublishAt = threadsPublishes + 2;
  await run(msk('2026-12-13', '19:00'));
  const r = row(env.DB, 18);
  assert.equal(r.status, 'publishing');
  assert.equal(JSON.parse(r.threads_ids).length, 1);
  assert.ok(lastSent().includes('Не получилось опубликовать'));
  reset();
  await run(msk('2026-12-13', '19:15'));
  const creates = calls.threads.filter((c) => c.path === '/v1.0/777/threads');
  assert.equal(creates.length, 1);
  assert.equal(creates[0].reply_to_id, JSON.parse(r.threads_ids)[0]);
  assert.equal(row(env.DB, 18).status, 'published');
  threadsFailPublishAt = 0;
  ok('цепочка, оборванная на середине, дописывается, а не публикуется заново');

  // A wrong OpenAI key stops the run instead of burning every message's tries.
  channel.push({ id: 19, date: '2026-12-13T10:00:00+00:00', voice: 65 });
  openaiDown = true;
  reset();
  await run(msk('2026-12-14', '10:00'));
  assert.equal(row(env.DB, 19).status, 'new');
  assert.equal(row(env.DB, 19).tries, 0);
  assert.ok(lastSent().includes('OpenAI 401'));
  openaiDown = false;
  reset();
  await run(msk('2026-12-14', '10:15'));
  assert.equal(row(env.DB, 19).status, 'queued');
  ok('неверный ключ OpenAI — одно предупреждение, голосовые не сгорают');

  // Too long a piece: the model is asked once to fix it.
  channel.push({ id: 20, date: '2026-12-13T12:00:00+00:00', voice: 65 });
  transcripts[20] = transcripts[19];
  let first = true;
  writer = (user) => {
    if (first) { first = false; return { suitable: true, reason: 'да', title: 'Длинно', posts: ['слово '.repeat(120), 'хвост'] }; }
    return { suitable: true, reason: 'да', title: 'Длинно', posts: ['коротко один', 'коротко два', 'коротко три'] };
  };
  reset();
  await run(msk('2026-12-14', '10:30'));
  writer = null;
  assert.equal(calls.write.length, 2);
  assert.ok(calls.write[1].messages.at(-1).content.startsWith('Исправь: пост 1 длиной'));
  assert.deepEqual(JSON.parse(row(env.DB, 20).parts), ['коротко один\n\nкоротко два\n\nкоротко три']);
  ok('слишком длинный пост модель исправляет сама, а короткие куски склеиваются в один пост');

  // Meta blocking the app: the message says at which step and with which code.
  reset();
  threadsBlocked = true;
  await run(msk('2026-12-14', '19:00'));
  threadsBlocked = false;
  assert.ok(lastSent().includes('Threads 400 (создание поста 1/2): API access blocked. [code 200, type OAuthException, fbtrace_id AbC123]'), lastSent());
  ok('если Meta блокирует, в сообщении видно шаг и код ошибки');
}

console.log('Страница со всеми постами');
{
  reset();
  await say('/bank');
  const link = lastSent().match(/href="https:\/\/bot\.test(\/bank\?key=[0-9a-f]+)"/)[1];
  const page = await (await call(link)).text();
  assert.ok(page.includes('Посты для Threads') && page.includes('вышел') && page.includes('анонс эфира'));
  assert.ok(page.includes(transcripts[11]));
  const onlyQueued = await (await call(link + '&status=queued')).text();
  assert.ok(!onlyQueued.includes('анонс эфира'));
  ok('/bank даёт личную ссылку на все посты и расшифровки');
}

console.log('Безопасность по умолчанию');
{
  env = makeEnv({ OWNER_CHAT_ID: '' });
  reset();
  await run(msk('2026-12-11', '10:00'));
  await run(msk('2026-12-11', '19:00'));
  assert.equal(calls.threads.filter((c) => c.path.endsWith('/threads')).length, 0);
  assert.equal(sent().length, 0);
  ok('пока не задан твой Telegram ID, ничего не публикуется');

  env = makeEnv({ THREADS_APP_SECRET: 'app-secret' });
  reset();
  await run(msk('2026-12-11', '10:00'));
  const ex = calls.threads.find((c) => c.path === '/access_token');
  assert.equal(ex.grant_type, 'th_exchange_token');
  assert.equal(ex.client_secret, 'app-secret');
  assert.equal(state(env.DB, 'threads_token'), 'long-1');
  env.THREADS_TOKEN = 'pasted-new-token';
  reset();
  await run(msk('2026-12-11', '10:15'));
  assert.equal(calls.threads.find((c) => c.path === '/access_token').access_token, 'pasted-new-token');
  ok('короткий токен меняется на 60-дневный; новый токен из Cloudflare сразу подхватывается');

  // Two runs at once: only one does the work.
  env = makeEnv();
  reset();
  await Promise.all([run(msk('2026-12-11', '10:00')), run(msk('2026-12-11', '10:00'))]);
  assert.equal(calls.transcribe.length, 4);
  ok('два прогона одновременно не делают работу дважды');
}

console.log('Голос без примет нейросети');
{
  const { noDashes, aiTells, STYLE_VERSION } = mod.style;
  assert.equal(noDashes('Тревога — это ум.'), 'Тревога, это ум.');
  assert.equal(noDashes('Так, — сказала она.'), 'Так, сказала она.');
  assert.equal(noDashes('— Привет.\n— Пока.'), 'Привет.\nПока.');
  assert.equal(noDashes('Медитировать 100–500 лет'), 'Медитировать 100-500 лет');
  assert.equal(noDashes('Без тире тут ничего не меняется - даже дефис.'), 'Без тире тут ничего не меняется - даже дефис.');
  ok('длинное и среднее тире не проходят ни в каком виде, дефис остаётся');

  assert.ok(aiTells(['Ум — это не враг.', 'Всё.']).includes('пост 1: длинное тире'));
  assert.ok(aiTells(['Вы по-настоящему здесь.', 'Да.'], 'ну просто будьте здесь').includes('по-настоящему'));
  assert.equal(aiTells(['Вы по-настоящему здесь.', 'Да.'], 'будьте здесь по-настоящему, ребят'), '');
  assert.ok(aiTells(['Ум шумит.', 'Попробуйте посмотреть на это иначе.'], 'ум шумит и всё').includes('советом'));
  assert.equal(aiTells(['Смотрите. Ум шумит.', 'Понимаете, так можно.'], 'смотрите ум шумит понимаете так можно'), '');
  ok('приметы нейросети находятся, а её собственные слова из голосового не считаются приметой');

  assert.ok(aiTells(['Тревога приходит без причины. И это нормально.', 'Ум ищет, за что зацепиться.'], 'тревога приходит просто так').includes('и это нормально'));
  assert.ok(aiTells(['Это о том, что ум шумит.', 'Да.'], 'ум шумит').includes('это о том, что'));
  assert.ok(aiTells(['Правда в том, что тело здесь.', 'Да.'], 'тело здесь').includes('правда в том'));
  assert.ok(aiTells(['Многие из нас живут в будущем.', 'Да.'], 'я живу в будущем').includes('многие из нас'));
  assert.ok(aiTells(['Это не слабость. Это просто ум.', 'Да.'], 'ну это ум шумит').includes('Это не X. Это Y.'));
  assert.equal(aiTells(['Это не слабость. Это просто ум.', 'И это нормально.'], 'ребят, это не слабость. это просто ум, и это нормально'), '');
  const rulesNow = mod.style.STYLE_RULES;
  assert.ok(rulesNow.includes('ЖИВОЙ РУССКИЙ') && rulesNow.includes('Кальки с английского'));
  assert.ok(!/[—–…]/.test(rulesNow), 'в правилах нет тире и многоточий');
  ok('кальки с английского и приём «Это не X. Это Y.» тоже приметы, если она сама так не говорила');

  // A fresh chain with tells: the model is asked once to clean it, then the guard.
  env = makeEnv();
  channel.length = 0;
  channel.push({ id: 31, date: '2025-01-05T10:00:00+00:00', voice: 70 });
  transcripts[31] = 'Ребят, смотрите. Ум шумит, а вы здесь. Ум шумит, а вы всё равно здесь. Понимаете, так можно.';
  let attempt = 0;
  writer = (user, messages) => {
    attempt++;
    if (attempt === 1) return { suitable: true, reason: 'да', title: 'Ум', posts: ['Ум шумит — словно радио.', 'Попробуйте посмотреть на это под другим углом.'] };
    return { suitable: true, reason: 'да', title: 'Ум', posts: ['Ребят, смотрите. Ум шумит — а вы здесь.', 'Понимаете, так можно.'] };
  };
  reset();
  await run(msk('2026-12-15', '10:00'));
  writer = null;
  assert.equal(calls.write.length, 2);
  const fix = calls.write[1].messages.at(-1).content;
  assert.ok(fix.startsWith('Это выдаёт текст нейросети') && fix.includes('длинное тире') && fix.includes('словно') && fix.includes('под другим углом'), fix);
  assert.ok(calls.write[0].messages[0].content.includes('ПРИМЕТЫ ТЕКСТА ОТ НЕЙРОСЕТИ'));
  assert.ok(!/[—–]/.test(calls.write[0].messages[0].content), 'в правилах для модели самих тире быть не должно');
  assert.deepEqual(JSON.parse(row(env.DB, 31).parts), ['Ребят, смотрите. Ум шумит, а вы здесь.\n\nПонимаете, так можно.']);
  assert.equal(state(env.DB, 'style:31'), String(STYLE_VERSION));
  const preview31 = sent().filter((m) => m.body.text.includes('выйдет один пост')).map((m) => m.body.text.replace(/<i>Поправить текст.*$/s, ''));
  assert.equal(preview31.length, 1);
  assert.ok(!/[—–]/.test(preview31[0]) && !preview31[0].includes('1/1'), preview31[0]);
  ok('новая цепочка с приметами отправляется на одну доработку; тире до превью не доходят');

  // The next post, rewritten under the new rules, may hold no finished thought: it is dropped and another shown.
  env = makeEnv();
  channel.length = 0;
  await run(msk('2026-12-15', '09:00')); // empty channel: just creates the tables
  const insert = (id, status, transcript, parts = [], version = 1) => env.DB.sql
    .prepare(`INSERT INTO posts (id, posted_at, seconds, status, transcript, title, parts, version) VALUES (?, '2025-01-06T10:00:00+00:00', 80, ?, ?, 'Старое', ?, ?)`)
    .run(id, status, transcript, JSON.stringify(parts), version);
  insert(51, 'queued', 'АНОНС. Через двадцать минут эфир в клубе, приходите все, жду вас всех там, будет очень интересно.', ['Эфир.', 'Приходите.']);
  insert(52, 'queued', 'Ум шумит, а вы здесь. Это нормально, так и должно быть всегда, ребят, не бойтесь этого шума.', ['Ум шумит, а вы здесь.', 'Это нормально.']);
  env.DB.sql.prepare(`INSERT INTO state (key, value) VALUES ('style:52', ?), ('next_id', '51'), ('next_day', '2026-12-16')`).run(String(STYLE_VERSION));
  reset();
  await run(msk('2026-12-15', '10:00'));
  assert.equal(row(env.DB, 51).status, 'skipped');
  assert.equal(calls.write.length, 1);
  assert.equal(state(env.DB, 'next_id'), '52');
  assert.ok(sent().some((m) => m.body.text.includes('оказался без законченной мысли')));
  assert.ok(sent().some((m) => m.body.text.includes('https://t.me/into_samadhi/52')));
  ok('если следующий пост после переписывания оказался пустым, он убирается и приходит другой');

  // Under new rules everything not yet out is written again from its transcript, the next post first.
  env = makeEnv();
  channel.length = 0;
  await run(msk('2026-12-15', '09:00'));
  insert(41, 'queued', 'Тревога это ум. Вернитесь в тело, ребят. Тело всегда здесь, а ум всё время где-то в будущем.', ['Тревога — это ум.', 'Вернитесь в тело.']);
  insert(42, 'skipped', 'Ну вот смотрите, ребят. Состояние первично. Всё остальное подтягивается за ним, проверьте.');
  insert(43, 'skipped', null);
  insert(44, 'published', 'Опубликованное уже. Не трогать это никогда больше, оно вышло.', ['Вышло.', 'Да.']);
  insert(45, 'rejected', 'Отклонённое тобой. Тоже не трогать никогда, ты его убрала.', ['Убрано.', 'Да.']);
  env.DB.sql.prepare(`INSERT INTO state (key, value) VALUES ('style:41', '2'), ('next_id', '41'), ('next_day', '2026-12-15')`).run();
  reset();
  await run(msk('2026-12-15', '10:00'));
  assert.equal(calls.write.length, 2);
  assert.ok(calls.write[0].messages[1].content.includes('Тревога это ум'), 'следующий пост переписывается первым');
  const system = calls.write[0].messages[0].content;
  assert.ok(system.includes('ЧИСТАЯ ЧЁТКАЯ МЫСЛЬ') && system.includes('"thought"') && !system.includes('ПРАВКА МИНИМАЛЬНАЯ'));
  const r41 = row(env.DB, 41);
  assert.equal(r41.status, 'queued');
  assert.equal(r41.version, 2);
  assert.ok(r41.thought.startsWith('Мысль: Тревога это ум.'));
  assert.ok(!JSON.parse(r41.parts).includes('Тревога — это ум.'));
  assert.equal(row(env.DB, 42).status, 'queued');
  assert.ok(row(env.DB, 42).thought.includes('Состояние первично'));
  assert.deepEqual([43, 44, 45].map((id) => row(env.DB, id).status), ['skipped', 'published', 'rejected']);
  assert.deepEqual(JSON.parse(row(env.DB, 44).parts), ['Вышло.', 'Да.']);
  assert.equal(state(env.DB, 'style:41'), String(STYLE_VERSION));
  assert.equal(state(env.DB, 'style:42'), String(STYLE_VERSION));
  assert.equal(state(env.DB, 'style:44'), null);
  assert.ok(sent().some((m) => m.body.text.startsWith('✨ Переписала следующий пост')));
  assert.ok(sent().at(-1).body.reply_markup.inline_keyboard[0].some((b) => b.callback_data === 'rw:41:2'));
  ok('старые посты переписываются в чистую мысль из расшифровки; пропущенные пересматриваются, вышедшие и убранные не трогаются');

  reset();
  await press('no:41:1');
  assert.equal(row(env.DB, 41).status, 'queued');
  await run(msk('2026-12-15', '10:15'));
  assert.equal(calls.write.length, 0);
  const bankKey = await mod.env.derivedKey(mod.env.config(env), 'bank');
  const bankPage = await (await call('/bank?key=' + bankKey)).text();
  assert.ok(bankPage.indexOf('Мысль: Тревога это ум.') < bankPage.indexOf('цепочка для Threads'));
  ok('кнопки старого превью не срабатывают; на странице /bank сначала чистая мысль, второй раз ничего не переписывается');

  // What she types by hand and what goes out are both without dashes.
  reset();
  await say('Тревога — это просто ум.', OWNER, msgId);
  assert.deepEqual(JSON.parse(row(env.DB, 41).parts)[1], 'Тревога, это просто ум.');
  env.DB.sql.prepare('UPDATE posts SET parts = ? WHERE id = 41').run(JSON.stringify(['Раз — два.', 'Три.']));
  reset();
  await run(msk('2026-12-15', '19:00'));
  const outTexts = calls.threads.filter((c) => c.path === '/v1.0/777/threads').map((c) => c.text);
  assert.deepEqual(outTexts, ['Раз, два.', 'Три.']);
  ok('и в ручной правке, и в самой публикации тире не проходят');
}

console.log('Смысл не искажается');
{
  const rules = mod.style.STYLE_RULES;
  assert.ok(rules.includes('НЕ ИСКАЖАЙ ЕЁ МЫСЛЬ') && rules.indexOf('НЕ ИСКАЖАЙ ЕЁ МЫСЛЬ') < rules.indexOf('ЧИСТАЯ ЧЁТКАЯ МЫСЛЬ'));
  assert.ok(!/[—–]/.test(rules));

  env = makeEnv();
  channel.length = 0;
  channel.push(
    { id: 61, date: '2025-02-01T10:00:00+00:00', voice: 90 },
    { id: 62, date: '2025-02-02T10:00:00+00:00', voice: 90 },
    { id: 63, date: '2025-02-03T10:00:00+00:00', voice: 90 },
  );
  transcripts[61] = 'Иногда тревога приходит, когда ничего не случилось. Это ум ищет, за что зацепиться. Я на это просто смотрю.';
  transcripts[62] = 'Мне кажется, деньги любят спокойствие. Когда я спокойна, они приходят легче. Но это мой опыт.';
  transcripts[63] = 'Тело всегда здесь, оно никуда не уходит. Ум уходит в будущее и там тревожится. Возвращайтесь в тело, ребят.';
  writer = (user, messages) => {
    const base = defaultWriter(user);
    const repairing = messages.at(-1).content.startsWith('Проверка смысла нашла');
    if (user.includes('Иногда тревога') && !repairing) {
      return { ...base, posts: ['Всегда тревога приходит, когда ничего не случилось.', 'Это ум ищет, за что зацепиться. Я на это просто смотрю.'] };
    }
    return base;
  };
  checker = (text) => {
    if (text.includes('Всегда тревога')) return { ok: false, issues: [{ text: 'Всегда тревога приходит', problem: 'она сказала «иногда»' }] };
    if (text.includes('деньги любят')) return { ok: false, issues: [{ text: 'Деньги любят спокойствие.', problem: 'у неё «мне кажется» и «это мой опыт», а тут правило для всех' }] };
    return { ok: true, issues: [] };
  };
  reset();
  await run(msk('2026-12-15', '10:00'));

  assert.equal(calls.check.length, 5, 'каждый текст проверяется, исправленный ещё раз');
  assert.ok(calls.check.every((c) => c.messages[1].content.includes('РАСШИФРОВКА ГОЛОСОВОГО') && c.messages[1].content.includes('ПОСТЫ ДЛЯ THREADS')));
  const repair = calls.write.find((w) => w.messages.at(-1).content.startsWith('Проверка смысла нашла') && w.messages[1].content.includes('Иногда тревога'));
  assert.ok(repair && repair.messages.at(-1).content.includes('она сказала «иногда»'));
  assert.ok(repair.messages.at(-2).content.includes('Всегда тревога'), 'модель видит, что именно она написала');
  const r61 = row(env.DB, 61);
  assert.equal(r61.status, 'queued');
  assert.ok(!r61.parts.includes('Всегда') && r61.parts.includes('Иногда тревога'));
  ok('если смысл ушёл («иногда» стало «всегда»), текст отправляется на исправление и проверяется ещё раз');

  const r62 = row(env.DB, 62);
  assert.equal(r62.status, 'skipped');
  assert.ok(r62.reason.startsWith('не получилось передать мысль без искажений') && r62.reason.includes('это мой опыт'), r62.reason);
  assert.equal(r62.parts, '[]');
  assert.equal(row(env.DB, 63).status, 'queued');
  assert.ok(!sent().some((m) => m.body.text.includes('Всегда тревога') || m.body.text.includes('деньги любят')));
  ok('если искажение осталось и после исправления, пост не выходит и в превью не попадает');

  // A rewrite she asked for that keeps distorting her thought: the old text stays.
  const next = Number(state(env.DB, 'next_id'));
  const before = row(env.DB, next);
  checker = () => ({ ok: false, issues: [{ text: 'что-то', problem: 'не так, как у неё' }] });
  reset();
  clock = msk('2026-12-15', '10:05');
  await press(`rw:${next}:${before.version}`);
  assert.deepEqual([row(env.DB, next).parts, row(env.DB, next).version], [before.parts, before.version]);
  reset();
  await run(msk('2026-12-15', '10:20'));
  assert.ok(sent().some((m) => m.body.text.includes('Не получилось переписать, пост остался прежним')));
  assert.deepEqual([row(env.DB, next).parts, row(env.DB, next).version], [before.parts, before.version]);
  ok('переписанный по кнопке текст с искажением не подменяет старый');
  writer = null;
  checker = null;
}

console.log('Короткая мысль — один пост');
{
  env = makeEnv();
  channel.length = 0;
  channel.push({ id: 71, date: '2025-03-01T10:00:00+00:00', voice: 60 });
  transcripts[71] = 'Состояние первично, ребят. Всё остальное подтягивается за ним. Проверьте это на себе, просто посмотрите сегодня.';
  writer = () => ({ suitable: true, reason: 'да', title: 'Состояние', thought: 'Состояние первично.', posts: ['Состояние первично, ребят.', 'Всё остальное подтягивается за ним.'] });
  reset();
  await run(msk('2026-12-15', '10:00'));
  writer = null;
  const system = calls.write[0].messages[0].content;
  assert.ok(system.includes('это ОДИН пост') && !system.includes('Раздели чистую мысль на'));
  assert.deepEqual(JSON.parse(row(env.DB, 71).parts), ['Состояние первично, ребят.\n\nВсё остальное подтягивается за ним.']);
  const shown = sent().filter((m) => m.body.text.includes('https://t.me/into_samadhi/71'));
  assert.equal(shown.length, 1);
  assert.ok(shown[0].body.text.startsWith('🗓 <b>Сегодня в 19:00</b> выйдет один пост') && !shown[0].body.text.includes('1/1'), shown[0].body.text);
  assert.ok(shown[0].body.text.includes('Поправить текст'));
  assert.deepEqual(shown[0].body.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['rw:71:1', 'no:71:1']);
  reset();
  await run(msk('2026-12-15', '19:00'));
  const creates = calls.threads.filter((c) => c.path === '/v1.0/777/threads');
  assert.equal(creates.length, 1);
  assert.ok(!('reply_to_id' in creates[0]));
  assert.equal(row(env.DB, 71).status, 'published');
  ok('мысль, которая помещается в один пост, выходит одним постом, без «1/1» и без цепочки');

  // What is already in the queue, cut into short pieces before this rule, is glued once, word for word.
  env = makeEnv();
  channel.length = 0;
  await run(msk('2026-12-15', '09:00'));
  env.DB.sql.prepare(`DELETE FROM state WHERE key = 'packed_v1'`).run();
  const add = (id, status, parts) => env.DB.sql
    .prepare(`INSERT INTO posts (id, posted_at, seconds, status, transcript, title, parts, version) VALUES (?, '2025-03-02T10:00:00+00:00', 80, ?, 'Расшифровка достаточно длинная, чтобы её можно было переписать при новых правилах, ребят.', 'Тема', ?, 1)`)
    .run(id, status, JSON.stringify(parts));
  add(81, 'queued', ['Крючок.', 'Мысль целиком.', 'Вывод.']);
  add(82, 'queued', [FILL, FILL]);
  add(83, 'published', ['Вышло.', 'Да.']);
  env.DB.sql.prepare(`INSERT INTO state (key, value) VALUES ('style:81', ?), ('style:82', ?), ('style:83', ?), ('next_id', '81'), ('next_day', '2026-12-15')`)
    .run(...Array(3).fill(String(mod.style.STYLE_VERSION)));
  reset();
  await run(msk('2026-12-15', '10:00'));
  assert.equal(calls.write.length, 0, 'склейка без модели и без денег');
  assert.deepEqual([JSON.parse(row(env.DB, 81).parts), row(env.DB, 81).version], [['Крючок.\n\nМысль целиком.\n\nВывод.'], 2]);
  assert.deepEqual([JSON.parse(row(env.DB, 82).parts), row(env.DB, 82).version], [[FILL, FILL], 1]);
  assert.deepEqual(JSON.parse(row(env.DB, 83).parts), ['Вышло.', 'Да.']);
  assert.ok(sent().some((m) => m.body.text.startsWith('✂️ Следующий пост помещается в один пост, склеила его')));
  assert.ok(sent().at(-1).body.reply_markup.inline_keyboard[0].some((b) => b.callback_data === 'rw:81:2'));
  reset();
  await press('no:81:1');
  assert.equal(row(env.DB, 81).status, 'queued');
  await run(msk('2026-12-15', '10:15'));
  assert.ok(!sent().some((m) => m.body.text.startsWith('✂️')));
  ok('посты, уже стоящие в очереди, склеиваются один раз, слово в слово; следующий приходит новым превью');
}

console.log('Файл для вставки в Cloudflare');
{
  const { bundle } = await import('./bundle.mjs');
  const { readFileSync, existsSync } = await import('node:fs');
  const committed = existsSync(here + 'worker.js') ? readFileSync(here + 'worker.js', 'utf8') : '';
  assert.ok(committed === (await bundle()), 'worker.js устарел: запусти npm run bundle и закоммить его');
  ok('worker.js собран из текущего кода');
}

function db() { return env.DB; }

console.log(`\n${n} проверок пройдено`);
