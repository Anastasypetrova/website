import { tg } from './telegram';
import { dayOf, now, json, HttpError, type Env } from './env';

/**
 * «Вопрос лично Анастасии»: a member writes in the app, the bot brings the question
 * to the admins' chat with the bot, and an admin answers by replying to that message.
 * The answer goes back to the member from the bot and is shown in the app.
 */

const DAILY = 5;

const admins = (env: Env) => (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function mine(env: Env, uid: number) {
  const qs = (await env.DB.prepare('SELECT id, text, at FROM questions WHERE user_id = ? ORDER BY at DESC LIMIT 50').bind(uid).all<any>()).results;
  if (!qs.length) return [];
  const rs = (await env.DB.prepare(`SELECT question_id, text, at FROM question_replies WHERE question_id IN (${qs.map(() => '?').join(',')}) ORDER BY at`)
    .bind(...qs.map((q) => q.id)).all<any>()).results;
  return qs.map((q) => ({ id: q.id, text: q.text, at: q.at, replies: rs.filter((r) => r.question_id === q.id).map((r) => ({ text: r.text, at: r.at })) }));
}

export async function questionRoutes(env: Env, req: Request, path: string, user: { id: number; first_name?: string; last_name?: string; username?: string }): Promise<Response | null> {
  if (path !== '/api/questions') return null;
  if (req.method === 'GET') return json(await mine(env, user.id));
  if (req.method !== 'POST') return null;

  const b = ((await req.json().catch(() => ({}))) || {}) as any;
  const text = String(b.text || '').trim().slice(0, 2000);
  if (text.length < 3) throw new HttpError(400, 'Напиши вопрос');
  const today = dayOf(env);
  const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM questions WHERE user_id = ? AND day = ?').bind(user.id, today).first<{ n: number }>())?.n ?? 0;
  if (n >= DAILY) throw new HttpError(429, `Сегодня уже ${DAILY} вопросов. Завтра можно снова`);

  const q = await env.DB.prepare('INSERT INTO questions (user_id, day, text, at) VALUES (?, ?, ?, ?) RETURNING id').bind(user.id, today, text, now()).first<{ id: number }>();
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Участник';
  const who = user.username ? `${esc(name)} (@${esc(user.username)})` : esc(name);
  let sent = 0;
  for (const a of admins(env)) {
    try {
      const m = await tg<{ message_id: number }>(env, 'sendMessage', {
        chat_id: a, parse_mode: 'HTML',
        text: `❓ <b>Вопрос от ${who}</b>\n\n${esc(text)}\n\n<i>Чтобы ответить, смахни это сообщение влево (или нажми «Ответить») и напиши ответ.</i>`
      });
      await env.DB.prepare('INSERT INTO question_msgs (chat_id, msg_id, question_id) VALUES (?, ?, ?)').bind(Number(a), m.message_id, q!.id).run();
      sent++;
    } catch (e) {
      // an admin who never pressed /start in the bot cannot be written to
      console.error('question to admin', a, (e as Error).message);
    }
  }
  if (!sent) console.error('question', q!.id, 'reached no admin');
  return json(await mine(env, user.id));
}

/** An admin replied to a question message in the bot chat. Returns true if it was handled. */
export async function handleAnswer(env: Env, msg: any): Promise<boolean> {
  const reply = msg.reply_to_message;
  if (!reply || !admins(env).includes(String(msg.from?.id))) return false;
  const link = await env.DB.prepare('SELECT question_id FROM question_msgs WHERE chat_id = ? AND msg_id = ?').bind(msg.chat.id, reply.message_id).first<{ question_id: number }>();
  if (!link) return false;
  const q = await env.DB.prepare('SELECT user_id FROM questions WHERE id = ?').bind(link.question_id).first<{ user_id: number }>();
  if (!q) return false;

  const text: string = typeof msg.text === 'string' ? msg.text : msg.caption || '';
  // voice, photo or video answers are copied to the member as they are; the app shows a note
  const media = typeof msg.text !== 'string';
  const shown = media ? `${text ? text + '\n\n' : ''}(${kindOf(msg)}: открой чат с ботом @fyc_club_bot)` : text;
  await env.DB.prepare('INSERT INTO question_replies (question_id, text, at) VALUES (?, ?, ?)').bind(link.question_id, shown.slice(0, 4000), now()).run();

  let delivered = true;
  try {
    await tg(env, 'sendMessage', { chat_id: q.user_id, text: 'Анастасия ответила на твой вопрос 💌' });
    if (media) await tg(env, 'copyMessage', { chat_id: q.user_id, from_chat_id: msg.chat.id, message_id: msg.message_id });
    else await tg(env, 'sendMessage', { chat_id: q.user_id, text });
  } catch {
    delivered = false; // she did not allow the bot to write: the answer is still in the app
  }
  await tg(env, 'sendMessage', {
    chat_id: msg.chat.id, reply_to_message_id: msg.message_id,
    text: delivered ? '✓ Ответ отправлен' : '✓ Ответ сохранён в приложении. В Telegram отправить не получилось: человек не разрешил боту писать'
  }).catch(() => {});
  return true;
}

function kindOf(m: any) {
  if (m.voice) return 'голосовой ответ';
  if (m.video_note) return 'видео-кружок';
  if (m.video) return 'видео';
  if (m.photo) return 'фото';
  if (m.audio) return 'аудио';
  return 'вложение';
}
