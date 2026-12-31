import { MAX_FILE, adminIds, getSetting, isAdmin, now, type Env } from './env';
import { settle } from './game';
import { dayFor } from './logic';
import { isClubMember, tg } from './telegram';
import { LOCKED, REMIND_HEADERS, SKIP_REPLY, THANKS, WELCOME } from './texts';

const openButton = (env: Env, text = 'Открыть комнату') => ({ inline_keyboard: [[{ text, web_app: { url: env.APP_URL } }]] });

async function touchUser(env: Env, from: any) {
  const t = now();
  await env.DB.prepare(
    `INSERT INTO users (id, first_name, last_name, username, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(id) DO UPDATE SET first_name = ?2, last_name = ?3, username = ?4, bot_blocked = 0`
  ).bind(from.id, from.first_name || '', from.last_name || '', from.username || '', t).run();
}

async function sendCover(env: Env, chatId: number, caption: string, reply_markup: unknown) {
  try {
    await tg(env, 'sendPhoto', { chat_id: chatId, photo: `${env.APP_URL}/cover.jpg`, caption, parse_mode: 'HTML', protect_content: true, reply_markup });
  } catch {
    await tg(env, 'sendMessage', { chat_id: chatId, text: caption, parse_mode: 'HTML', protect_content: true, reply_markup });
  }
}

export async function handleUpdate(env: Env, u: any) {
  if (u.callback_query) return onCallback(env, u.callback_query);
  if (u.my_chat_member) {
    const st = u.my_chat_member.new_chat_member?.status;
    if (u.my_chat_member.chat?.type === 'private' && (st === 'kicked' || st === 'left')) {
      await env.DB.prepare('UPDATE users SET bot_blocked = 1 WHERE id = ?').bind(u.my_chat_member.chat.id).run();
    }
    return;
  }
  const msg = u.message;
  if (!msg || msg.chat?.type !== 'private' || !msg.from) return;
  const uid: number = msg.from.id;
  await touchUser(env, msg.from);
  const text: string = msg.text || '';

  if (text.startsWith('/start')) {
    const member = isAdmin(env, uid) || (await isClubMember(env, uid).catch(() => false));
    await env.DB.prepare('UPDATE users SET member_ok = ?, member_checked_at = ? WHERE id = ?').bind(member ? 1 : 0, now(), uid).run();
    if (member) await sendCover(env, uid, WELCOME, openButton(env));
    else await sendCover(env, uid, LOCKED, { inline_keyboard: [[{ text: 'Оформить подписку', url: env.SUBSCRIBE_URL }]] });
    return;
  }
  if (text === '/id') {
    await tg(env, 'sendMessage', { chat_id: uid, text: `Твой номер в Телеграме: ${uid}` });
    return;
  }

  if (isAdmin(env, uid)) {
    // Anastasia sends an audio file: keep it for the admin.
    const f = msg.audio || msg.voice || (msg.document && /^audio\//.test(msg.document.mime_type || '') ? msg.document : null);
    if (f) {
      const name = f.file_name || msg.audio?.title || (msg.voice ? 'Голосовое' : 'Аудио');
      await env.DB.prepare('INSERT INTO uploads (name, file_id, file_size, mime, duration, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(name, f.file_id, f.file_size || 0, f.mime_type || (msg.voice ? 'audio/ogg' : 'audio/mpeg'), f.duration || 0, now()).run();
      const big = (f.file_size || 0) > MAX_FILE;
      await tg(env, 'sendMessage', {
        chat_id: uid,
        reply_to_message_id: msg.message_id,
        text: big
          ? `Файл больше 20 МБ (${Math.round(f.file_size / 1048576)} МБ). Телеграм не отдаёт такие боту, и в приложении он играть не будет. Сожми его (mp3, 64–96 кбит/с) и пришли снова.`
          : `Файл получен ✨ Открой админку → «Медитации» или «Награды», он там появится.`,
        reply_markup: big ? undefined : openButton(env, 'Открыть админку')
      });
      return;
    }
    // Anastasia replies to a message the bot passed on: send the reply to that person.
    const replyTo = msg.reply_to_message?.message_id;
    if (replyTo) {
      const r = await env.DB.prepare('SELECT user_id, question_id FROM relay WHERE admin_msg_id = ?').bind(replyTo).first<{ user_id: number; question_id: number }>();
      if (r) {
        if (r.question_id) await tg(env, 'sendMessage', { chat_id: r.user_id, text: '🌅 Ответ Анастасии на твой вопрос:', protect_content: true });
        await tg(env, 'copyMessage', { chat_id: r.user_id, from_chat_id: uid, message_id: msg.message_id, protect_content: true });
        if (r.question_id) {
          await env.DB.prepare('UPDATE questions SET answer = ?, answered_at = ? WHERE id = ?').bind(text || msg.caption || '[голосом]', now(), r.question_id).run();
        }
        await tg(env, 'sendMessage', { chat_id: uid, text: 'Отправила ✨', reply_to_message_id: msg.message_id });
        return;
      }
    }
  }

  // Anything else: pass it to Anastasia, as the old bot did.
  if (text || msg.voice || msg.photo || msg.video_note) {
    const club = await env.DB.prepare('SELECT member_ok FROM users WHERE id = ?').bind(uid).first<{ member_ok: number }>();
    const name = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ');
    const tag = club?.member_ok ? '' : ' (не в клубе)';
    for (const admin of adminIds(env)) {
      if (admin === uid) continue;
      try {
        const head = await tg<{ message_id: number }>(env, 'sendMessage', { chat_id: admin, text: `✉️ ${name} ${msg.from.username ? '@' + msg.from.username : ''}${tag}:\n\n${text || ''}`.trim() });
        await env.DB.prepare('INSERT OR REPLACE INTO relay (admin_msg_id, user_id, created_at) VALUES (?, ?, ?)').bind(head.message_id, uid, now()).run();
        if (!text) {
          const copy = await tg<{ message_id: number }>(env, 'copyMessage', { chat_id: admin, from_chat_id: uid, message_id: msg.message_id });
          await env.DB.prepare('INSERT OR REPLACE INTO relay (admin_msg_id, user_id, created_at) VALUES (?, ?, ?)').bind(copy.message_id, uid, now()).run();
        }
      } catch (e) {
        console.error('relay failed', e);
      }
    }
    await tg(env, 'sendMessage', { chat_id: uid, text: THANKS });
  }
}

async function onCallback(env: Env, q: any) {
  await tg(env, 'answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  if (q.data === 'skip') {
    await tg(env, 'sendMessage', { chat_id: q.from.id, text: SKIP_REPLY });
  }
}

const OLD_BOT = 'komnata_samadhi_bot';

/** One-time setup: webhook, the menu button, commands. */
export async function setup(env: Env) {
  const out: Record<string, unknown> = {};
  // The old bot lives on Amvera with real people in it. Taking its webhook silences it, so refuse.
  const self = await tg(env, 'getMe');
  if (self.username === OLD_BOT) return { error: `BOT_TOKEN от старого бота @${OLD_BOT}. Ничего не подключено. Нужен токен @samadhi_komnata_app_bot` };
  out.bot = self.username;
  out.webhook = await tg(env, 'setWebhook', {
    url: `${env.APP_URL}/bot/${env.WEBHOOK_SECRET}`,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message', 'callback_query', 'my_chat_member'],
    drop_pending_updates: true
  });
  out.menu = await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Комната', web_app: { url: env.APP_URL } } });
  out.commands = await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Открыть комнату' }, { command: 'id', description: 'Мой номер в Телеграме' }] });
  try {
    const m = await tg(env, 'getChatMember', { chat_id: env.CLUB_CHANNEL_ID, user_id: self.id });
    out.botInClub = m.status;
  } catch (e) {
    out.botInClub = 'бот не видит канал клуба: добавь его админом канала (' + (e as Error).message + ')';
  }
  return out;
}

/** Lets the bot go: no webhook, no app button. Another program with the same token can then answer people. */
export async function release(env: Env) {
  return {
    webhookRemoved: await tg(env, 'deleteWebhook', { drop_pending_updates: false }),
    menuReset: await tg(env, 'setChatMenuButton', { menu_button: { type: 'default' } }),
    info: { url: (await tg(env, 'getWebhookInfo')).url, bot: (await tg(env, 'getMe')).username }
  };
}

/**
 * Every 5 minutes: whose practice time has come. One message a day with all their circles,
 * only while something is not done today.
 */
export async function sendReminders(env: Env) {
  if ((await getSetting(env, 'remind_enabled')) === '0') return { sent: 0 };
  const rows = (await env.DB.prepare(
    `SELECT id, tz_min, remind_time, last_remind, member_ok, member_checked_at FROM users
      WHERE remind = 'on' AND remind_time != '' AND bot_blocked = 0 AND member_ok = 1
        AND id IN (SELECT user_id FROM circles WHERE status = 'active')`
  ).all<{ id: number; tz_min: number; remind_time: string; last_remind: string; member_ok: number; member_checked_at: number }>()).results;
  const meds = Object.fromEntries((await env.DB.prepare('SELECT id, title FROM meditations').all<{ id: string; title: string }>()).results.map((m) => [m.id, m.title]));
  let sent = 0;
  for (const u of rows) {
    const t = now();
    const local = new Date(t + u.tz_min * 60000);
    const today = dayFor(u.tz_min, t);
    if (u.last_remind === today) continue;
    const [hh, mm] = u.remind_time.split(':').map(Number);
    const diff = (local.getUTCHours() * 60 + local.getUTCMinutes() - (hh * 60 + mm) + 1440) % 1440;
    if (diff >= 10) continue;
    await env.DB.prepare('UPDATE users SET last_remind = ? WHERE id = ?').bind(today, u.id).run();
    // once a day make sure they are still in the club
    if (!isAdmin(env, u.id) && t - u.member_checked_at > 86400000) {
      const ok = await isClubMember(env, u.id).catch(() => true);
      await env.DB.prepare('UPDATE users SET member_ok = ?, member_checked_at = ? WHERE id = ?').bind(ok ? 1 : 0, t, u.id).run();
      if (!ok) continue;
    }
    const circles = await settle(env, u.id, today);
    if (!circles.length || circles.every((c) => c.last_day === today)) continue;
    const lines = circles.map((c) => `· ${meds[c.med_id] || 'Практика'} - сделано ${c.done}${c.period ? ` из ${c.period}` : ''}${c.last_day === today ? ' ✅' : ''}`);
    const header = REMIND_HEADERS[Math.floor(new Date(today + 'T00:00:00Z').getTime() / 86400000) % REMIND_HEADERS.length];
    try {
      await tg(env, 'sendMessage', {
        chat_id: u.id,
        text: header + '\n\n' + lines.join('\n'),
        protect_content: true,
        reply_markup: { inline_keyboard: [[{ text: 'Открыть практику', web_app: { url: env.APP_URL } }], [{ text: 'Не сегодня', callback_data: 'skip' }]] }
      });
      sent++;
    } catch (e) {
      if (/blocked|deactivated|chat not found/i.test((e as Error).message)) await env.DB.prepare('UPDATE users SET bot_blocked = 1 WHERE id = ?').bind(u.id).run();
      else console.error('reminder failed', u.id, e);
    }
  }
  return { sent };
}

/**
 * GET /api/import: meditations still without audio.
 * POST /api/import?id=<meditation>&dur=<seconds>&name=<file>: the bot sends the file silently to the first admin,
 * keeps Telegram's file id on the meditation and deletes the message. Files up to 20 MB (Telegram's limit for bots).
 */
export async function importRoute(env: Env, req: Request, url: URL): Promise<Response> {
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
  if (req.method === 'GET') {
    const r = await env.DB.prepare("SELECT id, title FROM meditations WHERE file_id = '' ORDER BY sort").all();
    return json(r.results);
  }
  const id = url.searchParams.get('id') || '';
  const med = await env.DB.prepare('SELECT id FROM meditations WHERE id = ?').bind(id).first();
  if (!med) return json({ error: 'нет такой медитации: ' + id }, 404);
  const admin = adminIds(env)[0];
  if (!admin) return json({ error: 'ADMIN_IDS пустой' }, 400);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength > MAX_FILE) return json({ error: 'файл больше 20 МБ' }, 413);
  const name = url.searchParams.get('name') || id + '.mp3';
  const form = new FormData();
  form.set('chat_id', String(admin));
  form.set('disable_notification', 'true');
  form.set('document', new File([bytes], name, { type: 'audio/mpeg' }));
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: form });
  const data = (await res.json()) as { ok: boolean; result?: any; description?: string };
  if (!data.ok) return json({ error: data.description }, 502);
  const msg = data.result;
  const f = msg.document || msg.audio;
  await tg(env, 'deleteMessage', { chat_id: admin, message_id: msg.message_id }).catch(() => {});
  const dur = Number(url.searchParams.get('dur')) || f.duration || 0;
  await env.DB.prepare('UPDATE meditations SET file_id = ?, file_size = ?, mime = ?, duration = CASE WHEN ? > 0 THEN ? ELSE duration END WHERE id = ?').bind(f.file_id, f.file_size, 'audio/mpeg', dur, dur, id).run();
  return json({ id, size: f.file_size });
}
