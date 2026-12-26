/**
 * What happens when Anastasia writes to the bot or presses a button.
 * Anyone else gets one line back — their own Telegram id, which is how she
 * finds hers when setting the bot up — and nothing more.
 */
import { config, derivedKey, type Config, type Env } from './env';
import { ensureSchema, findPreview, getPost, getState, setState, updatePost } from './db';
import { ensurePreview, rewrite, sendPreview, statusText } from './flow';
import { MAX_CHARS } from './prompt';
import { noDashes } from './style';
import { answerButton, dropButtons, esc, send } from './telegram';
import { humanDay, local, slotDay } from './time';

interface Update {
  message?: {
    message_id: number;
    chat: { id: number };
    text?: string;
    reply_to_message?: { message_id: number };
  };
  callback_query?: {
    id: string;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
}

const HELP = [
  'Я беру голосовые из канала «Энергия и состояние» и каждый день в 19:00 публикую из них пост в Threads (длинную мысль короткой цепочкой).',
  'Накануне я показываю тебе, что выйдет. Ничего не делать — значит «да».',
  '',
  '/status — сколько постов готово и когда следующий',
  '/next — показать следующий пост ещё раз',
  '/pause — не публиковать, пока не скажешь',
  '/resume — продолжить',
  '/bank — все посты и расшифровки на одной странице',
].join('\n');

export async function handleUpdate(
  env: Env,
  update: Update,
  origin: string,
  waitUntil: (p: Promise<unknown>) => void,
  now = new Date(),
) {
  const cfg = config(env);
  const db = env.DB;
  await ensureSchema(db);

  if (update.callback_query) {
    const cq = update.callback_query;
    const chat = String(cq.message?.chat.id ?? '');
    if (!cfg.ownerChatId || chat !== cfg.ownerChatId) return answerButton(cfg, cq.id, 'Это личный бот');
    const [action, idRaw, versionRaw] = String(cq.data ?? '').split(':');
    const post = await getPost(db, Number(idRaw));
    const messageId = cq.message?.message_id ?? 0;
    if (!post || post.version !== Number(versionRaw) || post.status !== 'queued') {
      await dropButtons(cfg, chat, messageId);
      return answerButton(cfg, cq.id, 'Это уже неактуально');
    }

    if (action === 'no') {
      await updatePost(db, post.id, { status: 'rejected', reason: 'убрала Анастасия' });
      await dropButtons(cfg, chat, messageId);
      await answerButton(cfg, cq.id, 'Убрала');
      await send(cfg, chat, '🚫 Убрала, этот пост не выйдет.');
      if (Number(await getState(db, 'next_id')) === post.id) {
        await setState(db, 'next_id', null);
        await ensurePreview(db, cfg, now);
        if (!(await getState(db, 'next_id'))) await send(cfg, chat, 'Других готовых постов пока нет — пришлю, как только появятся.');
      }
      return;
    }

    if (action === 'rw') {
      await setState(db, 'rewrite_pending', `${post.id}:${post.version}:${now.getTime()}`);
      await dropButtons(cfg, chat, messageId);
      await answerButton(cfg, cq.id, 'Переписываю…');
      await send(cfg, chat, '🔄 Переписываю, пришлю через минуту.');
      waitUntil(
        rewrite(db, cfg, post.id, post.version, now).catch((e) =>
          // The next 15-minute run picks it up again; say so only if it keeps failing.
          console.error('rewrite', e instanceof Error ? e.message : e),
        ),
      );
      return;
    }
    return answerButton(cfg, cq.id, '');
  }

  const m = update.message;
  if (!m) return;
  const chat = String(m.chat.id);
  const text = (m.text ?? '').trim();

  if (!cfg.ownerChatId || chat !== cfg.ownerChatId) {
    if (text.startsWith('/start')) {
      await send(cfg, chat, `Это личный бот. Твой Telegram ID: <code>${chat}</code>`);
    }
    return;
  }

  if (m.reply_to_message && text && !text.startsWith('/')) return correctPiece(cfg, db, chat, m.reply_to_message.message_id, text);

  const command = text.split(/[\s@]/)[0].toLowerCase();
  switch (command) {
    case '/start':
    case '/help':
      return send(cfg, chat, `Привет! ${HELP}`);
    case '/status':
      return send(cfg, chat, await statusText(db, cfg, now));
    case '/next': {
      const id = Number(await getState(db, 'next_id'));
      const post = id ? await getPost(db, id) : null;
      if (!post || post.status !== 'queued') {
        await ensurePreview(db, cfg, now);
        if (!(await getState(db, 'next_id'))) await send(cfg, chat, 'Готовых постов пока нет. Я ещё разбираю голосовые — пришлю, как только будет.');
        return;
      }
      const day = (await getState(db, 'next_day')) || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, 'last_day'));
      return sendPreview(db, cfg, post, day, now);
    }
    case '/pause':
      await setState(db, 'paused', '1');
      return send(cfg, chat, '⏸ Поставила на паузу. В Threads ничего не выйдет, пока не напишешь /resume. Голосовые я продолжаю разбирать.');
    case '/resume': {
      await setState(db, 'paused', null);
      const due = await getState(db, 'next_day');
      const t = local(now, cfg.timezone);
      let when = '';
      if (due) {
        const overdue = due <= t.day && (await getState(db, 'last_day')) !== t.day;
        when = !overdue
          ? `${humanDay(due, now, cfg.timezone)} в ${cfg.publishTime}`
          : t.minutes >= cfg.publishMinutes ? 'в ближайшие 15 минут' : `сегодня в ${cfg.publishTime}`;
      }
      return send(cfg, chat, `▶️ Продолжаю.${when ? ` Следующий пост выйдет ${when}.` : ''}`);
    }
    case '/bank': {
      const key = await derivedKey(cfg, 'bank');
      return send(cfg, chat, `Все посты и расшифровки: <a href="${origin}/bank?key=${key}">открыть</a>\nСсылка личная, не пересылай её.`);
    }
    default:
      return send(cfg, chat, HELP);
  }
}

async function correctPiece(cfg: Config, db: D1Database, chat: string, replyTo: number, text: string) {
  const ref = await findPreview(db, replyTo);
  if (!ref) return send(cfg, chat, 'Не поняла, какой кусочек поправить. Ответь прямо на сообщение с кусочком поста.');
  const post = await getPost(db, ref.postId);
  if (!post || post.version !== ref.version || post.status !== 'queued') {
    return send(cfg, chat, 'Это старая версия поста. Ответь на кусочек из последнего превью.');
  }
  const clean = noDashes(text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim());
  if (clean.length > MAX_CHARS) {
    return send(cfg, chat, `Получилось ${clean.length} знаков, а в один пост Threads влезает до ${MAX_CHARS}. Сократи, пожалуйста, и пришли ещё раз.`);
  }
  const parts = [...post.parts];
  parts[ref.part] = clean;
  await updatePost(db, post.id, { parts });
  return send(cfg, chat, `✍️ Поправила кусочек ${ref.part + 1}/${parts.length}:\n\n${esc(clean)}`);
}

