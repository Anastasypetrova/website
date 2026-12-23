import { dayOf, isAdmin, now, type Env } from './env';
import { tg } from './telegram';

/** Hashtags that mark a text post as library material. Posts with audio or video are always taken. */
const CONTENT_TAGS = new Set(['тело', 'лицо', 'массаж', 'тренировки', 'йога', 'уход', 'питание', 'рецепты', 'биохакинг', 'исцеление', 'эфиры', 'фильмы', 'практика']);

export function formatDuration(sec: number): string {
  if (!sec) return '';
  if (sec >= 3600) return `${Math.floor(sec / 3600)} ч ${Math.round((sec % 3600) / 60)} мин`;
  if (sec >= 1200) return `${Math.round(sec / 60)} мин`;
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** Turn a channel post into a library row, or null when it is just a chat post. Exported for tests. */
export function parsePost(post: any) {
  const text: string = post.text || post.caption || '';
  const tags = [...new Set([...text.matchAll(/#([\p{L}\d_]+)/gu)].map((m) => m[1].toLowerCase()))];
  const media = post.voice || post.audio || post.video || post.video_note || (post.document && /^(audio|video)\//.test(post.document.mime_type || '') ? post.document : null);
  const isAudio = !!(post.voice || post.audio || (post.document && /^audio\//.test(post.document.mime_type || '')));
  const isVideo = !!media && !isAudio;
  if (!media && !tags.some((t) => CONTENT_TAGS.has(t))) return null;

  const duration: number = media?.duration || 0;
  let sec = 'podcast';
  if (tags.includes('фильмы')) sec = 'film';
  else if (tags.includes('практика')) sec = 'practice';
  else if (tags.includes('эфиры') || (isVideo && duration >= 1200)) sec = 'live';
  else if (isVideo) sec = 'practice';
  else if (!media) sec = 'text';

  const lines = text.replace(/#[\p{L}\d_]+/gu, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const date = new Date((post.date || now() / 1000) * 1000);
  const dd = `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  const fallback = isAudio ? `Голосовое от ${dd}` : isVideo ? `Видео от ${dd}` : `Пост от ${dd}`;
  let title = (lines[0] || fallback).replace(/\s+/g, ' ');
  if (title.length > 90) title = title.slice(0, 87).trimEnd() + '…';
  const body = lines.slice(1).join(' ').slice(0, 600);

  return {
    id: post.message_id as number,
    title,
    text: body,
    sec,
    kind: isAudio ? 'audio' : isVideo ? 'video' : 'text',
    tags: tags.filter((t) => t !== 'практика'),
    dur: formatDuration(duration),
    file_id: isAudio ? media.file_id : '',
    file_size: media?.file_size || 0,
    mime: media?.mime_type || (post.voice ? 'audio/ogg' : ''),
    posted_at: (post.date || 0) * 1000
  };
}

async function saveMaterial(env: Env, post: any, edited: boolean) {
  const m = parsePost(post);
  if (!m) return;
  const existing = await env.DB.prepare('SELECT is_new FROM materials WHERE id = ?').bind(m.id).first<{ is_new: number }>();
  if (!existing) {
    if (edited) return; // an old post edited: not ours to add silently
    const sort = (await env.DB.prepare('SELECT COALESCE(MIN(sort), 0) - 1 AS s FROM materials').first<{ s: number }>())?.s ?? 0;
    await env.DB.prepare(
      'INSERT INTO materials (id,title,text,sec,kind,tags,dur,file_id,file_size,mime,pinned,hidden,is_new,posted_at,sort) VALUES (?,?,?,?,?,?,?,?,?,?,0,0,1,?,?)'
    ).bind(m.id, m.title, m.text, m.sec, m.kind, JSON.stringify(m.tags), m.dur, m.file_id, m.file_size, m.mime, m.posted_at, sort).run();
  } else if (existing.is_new) {
    // Not yet reviewed in the admin: follow the channel.
    await env.DB.prepare('UPDATE materials SET title=?, text=?, sec=?, kind=?, tags=?, dur=?, file_id=?, file_size=?, mime=? WHERE id=?')
      .bind(m.title, m.text, m.sec, m.kind, JSON.stringify(m.tags), m.dur, m.file_id, m.file_size, m.mime, m.id).run();
  } else if (m.file_id) {
    // Reviewed by hand: keep her title, sections and tags, refresh only the file.
    await env.DB.prepare('UPDATE materials SET file_id=?, file_size=?, mime=?, dur=? WHERE id=?').bind(m.file_id, m.file_size, m.mime, m.dur, m.id).run();
  }
}

function openButton(env: Env, text = 'Открыть клуб') {
  return { inline_keyboard: [[{ text, web_app: { url: env.APP_URL } }]] };
}

export async function handleUpdate(env: Env, u: any) {
  const post = u.channel_post || u.edited_channel_post;
  if (post && String(post.chat?.id) === env.CHANNEL_ID) {
    await saveMaterial(env, post, !!u.edited_channel_post);
    return;
  }

  const cm = u.chat_member;
  if (cm && String(cm.chat?.id) === env.CHANNEL_ID) {
    const inside = (s: string) => ['creator', 'administrator', 'member', 'restricted'].includes(s);
    const was = inside(cm.old_chat_member?.status), is = inside(cm.new_chat_member?.status);
    if (was !== is) {
      await env.DB.prepare('INSERT INTO member_events (user_id, kind, at) VALUES (?,?,?)').bind(cm.new_chat_member.user.id, is ? 'join' : 'leave', now()).run();
      if (!is) await env.DB.prepare('UPDATE users SET member_ok = 0, member_checked_at = 0 WHERE id = ?').bind(cm.new_chat_member.user.id).run();
    }
    return;
  }

  const msg = u.message;
  if (msg && msg.chat?.type === 'private' && typeof msg.text === 'string') {
    const cmd = msg.text.split(/[\s@]/)[0];
    if (cmd === '/id') {
      await tg(env, 'sendMessage', { chat_id: msg.chat.id, text: `Твой Telegram ID: ${msg.from.id}` });
    } else if (cmd === '/start' || cmd === '/app') {
      await tg(env, 'sendMessage', {
        chat_id: msg.chat.id,
        text: 'Привет! Это приложение клуба Forever Young Club: челленджи, библиотека, чат и твой камень. Открывай кнопкой ниже.',
        reply_markup: openButton(env)
      });
    }
  }
}

/** One-time setup after deploy: webhook, menu button, commands. Opened by Anastasia in a browser. */
export async function setup(env: Env) {
  const out: Record<string, unknown> = {};
  out.webhook = await tg(env, 'setWebhook', {
    url: `${env.APP_URL}/bot/${env.WEBHOOK_SECRET}`,
    secret_token: env.WEBHOOK_SECRET,
    allowed_updates: ['message', 'channel_post', 'edited_channel_post', 'chat_member'],
    drop_pending_updates: true
  });
  out.menu = await tg(env, 'setChatMenuButton', { menu_button: { type: 'web_app', text: 'Клуб', web_app: { url: env.APP_URL } } });
  out.commands = await tg(env, 'setMyCommands', { commands: [{ command: 'start', description: 'Открыть клуб' }, { command: 'id', description: 'Мой Telegram ID' }] });
  try {
    const m = await tg(env, 'getChatMember', { chat_id: env.CHANNEL_ID, user_id: (await tg(env, 'getMe')).id });
    out.botInChannel = m.status;
  } catch (e) {
    out.botInChannel = 'не найден в канале: добавь бота админом канала (' + (e as Error).message + ')';
  }
  return out;
}

/** Evening reminder to members who opened the app this month but marked nothing today. */
export async function sendReminders(env: Env) {
  const on = await env.DB.prepare("SELECT value FROM settings WHERE key = 'remind_enabled'").first<{ value: string }>();
  if (on?.value !== '1') return { sent: 0 };
  const text = (await env.DB.prepare("SELECT value FROM settings WHERE key = 'remind_text'").first<{ value: string }>())?.value || 'Загляни в клуб';
  const today = dayOf(env);
  const monthAgo = now() - 30 * 86400000;
  const rows = await env.DB.prepare(
    'SELECT id FROM users WHERE member_ok = 1 AND remind = 1 AND blocked = 0 AND last_seen >= ? AND id NOT IN (SELECT DISTINCT user_id FROM logs WHERE day = ?)'
  ).bind(monthAgo, today).all<{ id: number }>();
  let sent = 0;
  for (const r of rows.results) {
    try {
      await tg(env, 'sendMessage', { chat_id: r.id, text, reply_markup: openButton(env, 'Отметиться') });
      sent++;
    } catch {
      // the person never started the bot or blocked it: nothing to do
    }
    await new Promise((res) => setTimeout(res, 50));
  }
  return { sent };
}

/**
 * Old posts came from the export without their audio. The bot forwards each to an admin's private chat,
 * reads the file id from the copy and deletes the copy. Fails when the channel forbids forwarding.
 */
export async function backfillAudio(env: Env, adminId: number, limit = 15) {
  if (!isAdmin(env, adminId)) return { done: 0, failed: 0 };
  const rows = await env.DB.prepare("SELECT id FROM materials WHERE kind = 'audio' AND file_id = '' ORDER BY sort LIMIT ?").bind(limit).all<{ id: number }>();
  let done = 0, failed = 0;
  const errors: string[] = [];
  for (const { id } of rows.results) {
    try {
      const copy = await tg(env, 'forwardMessage', { chat_id: adminId, from_chat_id: env.CHANNEL_ID, message_id: id, disable_notification: true });
      const media = copy.voice || copy.audio || (copy.document && /^audio\//.test(copy.document.mime_type || '') ? copy.document : null);
      if (media) {
        await env.DB.prepare('UPDATE materials SET file_id=?, file_size=?, mime=?, dur=CASE WHEN dur = \'\' THEN ? ELSE dur END WHERE id=?')
          .bind(media.file_id, media.file_size || 0, media.mime_type || 'audio/ogg', formatDuration(media.duration || 0), id).run();
        done++;
      } else failed++;
      await tg(env, 'deleteMessage', { chat_id: adminId, message_id: copy.message_id }).catch(() => {});
    } catch (e) {
      failed++;
      errors.push(`${id}: ${(e as Error).message}`);
    }
  }
  const left = (await env.DB.prepare("SELECT COUNT(*) AS n FROM materials WHERE kind = 'audio' AND file_id = ''").first<{ n: number }>())?.n ?? 0;
  return { done, failed, left, errors: errors.slice(0, 3) };
}
