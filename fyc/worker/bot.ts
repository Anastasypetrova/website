import { handleAnswer } from './questions';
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
  const hasYt = /(?:youtu\.be\/|youtube\.com\/)/.test(text);
  if (!media && !hasYt && !tags.some((t) => CONTENT_TAGS.has(t))) return null;

  const yt = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|live\/|embed\/))([\w-]{11})/);
  const youtube = !media && yt ? yt[1] : '';
  const duration: number = media?.duration || 0;
  let sec = 'podcast';
  if (tags.includes('фильмы')) sec = 'film';
  else if (tags.includes('практика')) sec = 'practice';
  else if (tags.includes('эфиры') || (isVideo && duration >= 1200)) sec = 'live';
  else if (isVideo || youtube) sec = 'practice';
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
    kind: isAudio ? 'audio' : isVideo || youtube ? 'video' : 'text',
    youtube,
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
      'INSERT INTO materials (id,title,text,sec,kind,tags,dur,file_id,file_size,mime,youtube,pinned,hidden,is_new,posted_at,sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,0,1,?,?)'
    ).bind(m.id, m.title, m.text, m.sec, m.kind, JSON.stringify(m.tags), m.dur, m.file_id, m.file_size, m.mime, m.youtube, m.posted_at, sort).run();
  } else if (existing.is_new) {
    // Not yet reviewed in the admin: follow the channel.
    await env.DB.prepare('UPDATE materials SET title=?, text=?, sec=?, kind=?, tags=?, dur=?, file_id=?, file_size=?, mime=?, youtube=? WHERE id=?')
      .bind(m.title, m.text, m.sec, m.kind, JSON.stringify(m.tags), m.dur, m.file_id, m.file_size, m.mime, m.youtube, m.id).run();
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

  if (u.message_reaction && String(u.message_reaction.chat?.id) === (await groupId(env))) {
    await saveReaction(env, u.message_reaction);
    return;
  }

  const gm = u.message || u.edited_message;
  if (gm && gm.chat?.type !== 'private' && String(gm.chat?.id) === (await groupId(env))) {
    await saveGroupMessage(env, gm, !!u.edited_message);
    return;
  }

  const msg = u.message;
  if (msg && msg.chat?.type === 'private' && (await handleAnswer(env, msg))) return;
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
    allowed_updates: ['message', 'edited_message', 'message_reaction', 'channel_post', 'edited_channel_post', 'chat_member'],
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
  try {
    const chat = await tg(env, 'getChat', { chat_id: env.CHANNEL_ID });
    if (!chat.linked_chat_id) throw new Error('к каналу не привязана группа');
    await setSetting(env, 'group_id', String(chat.linked_chat_id));
    const me = await tg(env, 'getMe');
    out.botInGroup = (await tg(env, 'getChatMember', { chat_id: chat.linked_chat_id, user_id: me.id })).status;
    const link = await tg(env, 'createChatInviteLink', { chat_id: chat.linked_chat_id, name: 'Приложение клуба' }).catch(() => null);
    if (link?.invite_link) await setSetting(env, 'group_link', link.invite_link);
    out.groupLink = !!link?.invite_link;
  } catch (e) {
    out.botInGroup = 'чат не подключён: ' + (e as Error).message;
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
 * Old posts came from the channel export without their files. The bot forwards each post to an admin's
 * private chat, keeps the file id from the copy and deletes the copy at once. Works only while
 * "restrict saving content" is off in the channel. Files up to 20 MB can then be played in the app.
 */
export async function backfillMedia(env: Env, adminId: number, limit = 20) {
  const rows = await env.DB.prepare("SELECT id FROM materials WHERE kind IN ('audio', 'video') AND file_id = '' AND r2_key = '' AND youtube = '' AND id NOT IN (SELECT CAST(value AS INTEGER) FROM settings WHERE key LIKE 'nofile:%') ORDER BY sort LIMIT ?")
    .bind(limit).all<{ id: number }>();
  let done = 0, failed = 0;
  const errors: string[] = [];
  for (const { id } of rows.results) {
    try {
      const copy = await tg(env, 'forwardMessage', { chat_id: adminId, from_chat_id: env.CHANNEL_ID, message_id: id, disable_notification: true });
      await tg(env, 'deleteMessage', { chat_id: adminId, message_id: copy.message_id }).catch(() => {});
      const doc = copy.document && /^(audio|video)\//.test(copy.document.mime_type || '') ? copy.document : null;
      const media = copy.voice || copy.audio || copy.video || copy.video_note || doc;
      if (media) {
        const isAudio = !!(copy.voice || copy.audio || (doc && /^audio\//.test(doc.mime_type)));
        const mime = media.mime_type || (copy.voice ? 'audio/ogg' : 'video/mp4');
        await env.DB.prepare("UPDATE materials SET file_id = ?, file_size = ?, mime = ?, kind = ?, dur = CASE WHEN dur = '' THEN ? ELSE dur END WHERE id = ?")
          .bind(media.file_id, media.file_size || 0, mime, isAudio ? 'audio' : 'video', formatDuration(media.duration || 0), id).run();
        done++;
      } else {
        failed++;
        await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(`nofile:${id}`, String(id)).run();
      }
    } catch (e) {
      failed++;
      errors.push(`${id}: ${(e as Error).message}`);
      await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').bind(`nofile:${id}`, String(id)).run();
    }
  }
  const left = (await env.DB.prepare("SELECT COUNT(*) AS n FROM materials WHERE kind IN ('audio', 'video') AND file_id = '' AND r2_key = '' AND youtube = '' AND id NOT IN (SELECT CAST(value AS INTEGER) FROM settings WHERE key LIKE 'nofile:%')").first<{ n: number }>())?.n ?? 0;
  return { done, failed, left, errors: errors.slice(0, 5) };
}

async function setSetting(env: Env, key: string, value: string) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

/** Id of the discussion group linked to the channel (saved by setup). */
export async function groupId(env: Env): Promise<string> {
  return (await env.DB.prepare("SELECT value FROM settings WHERE key = 'group_id'").first<{ value: string }>())?.value || '';
}

function senderName(m: any): string {
  if (m.sender_chat) return m.sender_chat.title || 'Канал';
  return [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || 'Участница';
}

const small = (f: any) => (f && (f.file_size || 0) <= 20e6 ? f.file_id : undefined);

type Described = { kind: string; text: string; entities?: any[]; file_id?: string; mime?: string; dur?: number; extra?: Record<string, unknown> };

/** Everything the app needs to draw a message the way Telegram does. */
function describe(m: any): Described {
  const text = m.text || m.caption || '';
  const entities = m.entities || m.caption_entities || undefined;
  const base = { text, entities };
  if (m.photo) {
    const p = [...m.photo].sort((a: any, b: any) => a.width - b.width).find((x: any) => x.width >= 640) || m.photo[m.photo.length - 1];
    return { ...base, kind: 'photo', file_id: p.file_id, mime: 'image/jpeg', extra: { w: p.width, h: p.height, spoiler: !!m.has_media_spoiler } };
  }
  if (m.voice) return { ...base, kind: 'voice', file_id: small(m.voice), mime: m.voice.mime_type || 'audio/ogg', dur: m.voice.duration };
  if (m.video_note) return { ...base, kind: 'video_note', file_id: small(m.video_note), mime: 'video/mp4', dur: m.video_note.duration };
  if (m.video) return { ...base, kind: 'video', file_id: small(m.video), mime: m.video.mime_type || 'video/mp4', dur: m.video.duration, extra: { w: m.video.width, h: m.video.height } };
  if (m.animation) return { ...base, kind: 'animation', file_id: small(m.animation), mime: m.animation.mime_type || 'video/mp4', extra: { w: m.animation.width, h: m.animation.height } };
  if (m.audio) return { ...base, kind: 'audio', file_id: small(m.audio), mime: m.audio.mime_type || 'audio/mpeg', dur: m.audio.duration, extra: { title: m.audio.title || m.audio.file_name || 'Аудио', performer: m.audio.performer || '' } };
  if (m.sticker) {
    const st = m.sticker;
    // animated (.tgs) stickers need a Lottie player: their still preview is shown instead
    if (st.is_animated) return { kind: 'sticker', text: st.emoji || '', file_id: small(st.thumbnail), mime: 'image/webp' };
    return { kind: 'sticker', text: st.emoji || '', file_id: small(st), mime: st.is_video ? 'video/webm' : 'image/webp', extra: { video: !!st.is_video } };
  }
  if (m.document) {
    const d = m.document, mime = d.mime_type || '';
    if (/^(audio|video)\//.test(mime)) {
      const kind = mime.startsWith('audio/') ? 'audio' : 'video';
      return { ...base, kind, file_id: small(d), mime, extra: { title: d.file_name || '' } };
    }
    if (/^image\//.test(mime) && mime !== 'image/svg+xml') return { ...base, kind: 'photo', file_id: small(d), mime, extra: { name: d.file_name } };
    return { ...base, kind: 'document', extra: { name: d.file_name || 'Файл', size: d.file_size || 0 } };
  }
  if (m.poll) return { kind: 'poll', text: m.poll.question || '', extra: { options: (m.poll.options || []).map((o: any) => o.text), quiz: m.poll.type === 'quiz', anonymous: !!m.poll.is_anonymous } };
  if (m.location) return { kind: 'location', text: m.venue?.title || '', extra: { lat: m.location.latitude, lon: m.location.longitude } };
  if (m.contact) return { kind: 'contact', text: [m.contact.first_name, m.contact.last_name].filter(Boolean).join(' ') };
  if (m.dice) return { kind: 'text', text: m.dice.emoji };
  return { ...base, kind: 'text' };
}

function forwardedFrom(m: any): string {
  const o = m.forward_origin;
  if (!o) return '';
  if (o.type === 'user') return [o.sender_user?.first_name, o.sender_user?.last_name].filter(Boolean).join(' ');
  if (o.type === 'hidden_user') return o.sender_user_name || '';
  if (o.type === 'chat') return o.sender_chat?.title || '';
  if (o.type === 'channel') return o.chat?.title || '';
  return '';
}

/** Saves a message of the club's discussion group so the app can show the chat. */
async function saveGroupMessage(env: Env, m: any, edited: boolean) {
  // service messages (joins, pins, title changes…) are not part of the conversation
  if (m.new_chat_members || m.left_chat_member || m.pinned_message || m.new_chat_title || m.new_chat_photo || m.forum_topic_created) return;
  if (typeof m.text === 'string' && /^\/\w+(@\w+)?$/.test(m.text.trim())) return;
  const d = describe(m);
  if (!d.text && d.kind === 'text') return;
  if (edited) {
    await env.DB.prepare('UPDATE group_msgs SET text = ?, entities = ?, edited = 1 WHERE msg_id = ?')
      .bind(d.text.slice(0, 4000), d.entities ? JSON.stringify(d.entities) : null, m.message_id).run();
    return;
  }
  const r = m.reply_to_message;
  const isReply = r && !(m.is_topic_message && r.forum_topic_created);
  const post = !!m.is_automatic_forward;
  const author = post || (!!m.sender_chat && String(m.sender_chat.id) === env.CHANNEL_ID) || (m.from && isAdmin(env, m.from.id));
  const extra = { ...(d.extra || {}), ...(post ? { post: true } : {}), ...(m.quote?.text ? { quote: m.quote.text } : {}) };
  await env.DB.prepare(
    `INSERT OR IGNORE INTO group_msgs (msg_id, user_id, name, is_author, text, kind, file_id, mime, dur, reply_to, reply_name, reply_text, at,
       entities, extra, album, fwd)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    m.message_id, post ? null : m.from?.id || null, post ? m.sender_chat?.title || 'Forever Young Club' : senderName(m), author ? 1 : 0,
    d.text.slice(0, 4000), d.kind, d.file_id || null, d.mime || null, d.dur || null,
    isReply ? r.message_id : null, isReply ? (r.is_automatic_forward ? 'Пост канала' : senderName(r)) : null,
    isReply ? (m.quote?.text || describe(r).text || LABELS[describe(r).kind] || '').slice(0, 140) : null, m.date * 1000,
    d.entities ? JSON.stringify(d.entities) : null, Object.keys(extra).length ? JSON.stringify(extra) : null,
    m.media_group_id || null, forwardedFrom(m) || null
  ).run();
  if (m.from && !post && !m.sender_chat) await refreshAvatar(env, m.from.id);
}

const LABELS: Record<string, string> = { photo: 'Фото', voice: 'Голосовое', video_note: 'Кружок', video: 'Видео', animation: 'GIF', audio: 'Аудио', sticker: 'Стикер', document: 'Файл', poll: 'Опрос', location: 'Место', contact: 'Контакт' };

/** Profile photo of a chat member, checked at most once a week. */
async function refreshAvatar(env: Env, userId: number) {
  const row = await env.DB.prepare('SELECT checked_at FROM group_avatars WHERE user_id = ?').bind(userId).first<{ checked_at: number }>();
  if (row && Date.now() - row.checked_at < 7 * 86400000) return;
  let fileId: string | null = null;
  try {
    const p = await tg(env, 'getUserProfilePhotos', { user_id: userId, limit: 1 });
    const sizes = p.photos?.[0];
    if (sizes?.length) fileId = ([...sizes].sort((a: any, b: any) => a.width - b.width).find((x: any) => x.width >= 160) || sizes[sizes.length - 1]).file_id;
  } catch { /* hidden by privacy settings */ }
  await env.DB.prepare('INSERT INTO group_avatars (user_id, file_id, checked_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET file_id = excluded.file_id, checked_at = excluded.checked_at')
    .bind(userId, fileId, Date.now()).run();
}

/** Someone put or removed a reaction in the club chat. */
async function saveReaction(env: Env, r: any) {
  const uid = r.user?.id || r.actor_chat?.id;
  if (!uid) return;
  const emo = (x: any) => (x.type === 'emoji' ? x.emoji : x.type === 'paid' ? '⭐️' : '❤️');
  const stmts = [env.DB.prepare('DELETE FROM group_reacts WHERE msg_id = ? AND user_id = ?').bind(r.message_id, uid)];
  for (const x of r.new_reaction || []) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO group_reacts (msg_id, user_id, emoji) VALUES (?, ?, ?)').bind(r.message_id, uid, emo(x)));
  await env.DB.batch(stmts);
}

/** Old messages from the export. Telegram exports carry names, not user ids: names are matched to known people. */
export async function importChat(env: Env, items: any[]) {
  if (!items.length) return { saved: 0 };
  const known = await env.DB.prepare(
    `SELECT id, TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) AS full, first_name FROM users
     UNION ALL SELECT DISTINCT user_id, name, name FROM group_msgs WHERE user_id > 0`
  ).all<{ id: number; full: string; first_name: string }>();
  const byName = new Map<string, number>();
  for (const k of known.results) {
    if (k.full) byName.set(k.full.toLowerCase(), k.id);
  }
  const standIn = (name: string) => {
    let h = 0;
    for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) | 0;
    return -(Math.abs(h) % 1e9) - 1;
  };
  const stmts = items.map((m) => {
    const post = /forever young club/i.test(m.name || '');
    const uid = post ? null : byName.get(String(m.name || '').toLowerCase()) ?? standIn(m.name || '?');
    const author = post || (uid !== null && uid > 0 && isAdmin(env, uid));
    const extra = { ...(m.extra || {}), ...(post ? { post: true } : {}) };
    const dur = extra.dur || null;
    delete extra.dur;
    return env.DB.prepare(
      `INSERT OR IGNORE INTO group_msgs (msg_id, user_id, name, is_author, text, kind, dur, reply_to, reply_name, reply_text, at, entities, extra, fwd, hist_reacts)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).bind(
      m.id, uid, post ? 'Forever Young Club' : m.name || 'Участница', author ? 1 : 0, String(m.text || '').slice(0, 4000), m.kind || 'text', dur,
      m.replyTo || null, m.replyName || null, m.replyText || null, m.at || Date.now(),
      m.entities?.length ? JSON.stringify(m.entities) : null, Object.keys(extra).length ? JSON.stringify(extra) : null,
      m.fwd || null, m.reacts?.length ? JSON.stringify(m.reacts) : null
    );
  });
  const res = await env.DB.batch(stmts);
  return { saved: res.reduce((n, r) => n + (r.meta?.changes || 0), 0) };
}

/** The file of one Telegram message, in the shape the chat keeps. */
function fileOf(m: any): { file_id: string; mime: string; size: number } | null {
  if (m.photo) {
    const p = [...m.photo].sort((a: any, b: any) => a.width - b.width).find((x: any) => x.width >= 640) || m.photo[m.photo.length - 1];
    return { file_id: p.file_id, mime: 'image/jpeg', size: p.file_size || 0 };
  }
  const f = m.voice || m.video_note || m.video || m.animation || m.audio || m.sticker || m.document;
  if (!f) return null;
  const mime = m.sticker ? (m.sticker.is_video ? 'video/webm' : 'image/webp') : m.video_note ? 'video/mp4' : f.mime_type || 'application/octet-stream';
  return { file_id: m.sticker?.is_animated ? m.sticker.thumbnail?.file_id : f.file_id, mime, size: f.file_size || 0 };
}

/** Gets a file for an old chat message: forwards it from the group, or sends the copy from the export. */
export async function importChatFile(env: Env, id: number, kind: string, name: string, body: ArrayBuffer) {
  const admin = Number((env.ADMIN_IDS || '').split(',')[0]);
  const group = await groupId(env);
  if (!admin || !group || !id) return { ok: false, error: 'not configured' };
  let msg: any;
  try {
    if (!body.byteLength) {
      msg = await tg(env, 'forwardMessage', { chat_id: admin, from_chat_id: group, message_id: id, disable_notification: true });
    } else {
      const form = new FormData();
      form.set('chat_id', String(admin));
      form.set('disable_notification', 'true');
      const field = kind === 'photo' ? 'photo' : 'document';
      form.set(field, new File([body], name || 'file'));
      const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${kind === 'photo' ? 'sendPhoto' : 'sendDocument'}`, { method: 'POST', body: form });
      const data = (await res.json()) as any;
      if (!data.ok) return { ok: false, error: data.description };
      msg = data.result;
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  await tg(env, 'deleteMessage', { chat_id: admin, message_id: msg.message_id }).catch(() => {});
  const f = fileOf(msg);
  if (!f?.file_id || f.size > 20 * 1024 * 1024) return { ok: false, error: 'no file or too big' };
  const mime = kind === 'voice' && f.mime === 'application/octet-stream' ? 'audio/ogg' : f.mime;
  await env.DB.prepare('UPDATE group_msgs SET file_id = ?, mime = ? WHERE msg_id = ?').bind(f.file_id, mime, id).run();
  return { ok: true };
}
