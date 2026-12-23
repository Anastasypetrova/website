import { ACTION_DAILY_LIMIT, ACTION_POINTS, DIRS, HttpError, LISTEN_POINTS, dayOf, isAdmin, json, now, type Dir, type Env } from './env';
import { profile } from './game';
import { checkMediaToken, isChannelMember, signMediaToken, tg, verifyInitData, type TgUser } from './telegram';

export interface Session {
  user: TgUser;
  admin: boolean;
}

const MEMBER_TTL = 30 * 60 * 1000;

/** Who is calling: from Telegram's signed initData, plus a cached check that they are in the paid channel. */
export async function authenticate(env: Env, req: Request): Promise<Session> {
  const url = new URL(req.url);
  let user: TgUser | null = null;
  if (env.DEV_USER_ID && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
    user = { id: Number(env.DEV_USER_ID), first_name: 'Маша' };
  } else {
    const auth = req.headers.get('authorization') || '';
    user = await verifyInitData(env, auth.startsWith('tma ') ? auth.slice(4) : '');
  }
  if (!user) throw new HttpError(401, 'Открой приложение из Телеграма');

  const t = now();
  const row = await env.DB.prepare('SELECT member_ok, member_checked_at, blocked FROM users WHERE id = ?').bind(user.id).first<{ member_ok: number; member_checked_at: number; blocked: number }>();
  const admin = isAdmin(env, user.id);
  let memberOk = row?.member_ok === 1 && t - (row?.member_checked_at || 0) < MEMBER_TTL;
  if (!memberOk && !admin) {
    memberOk = env.DEV_USER_ID ? true : await isChannelMember(env, user.id).catch(() => false);
  }
  await env.DB.prepare(
    `INSERT INTO users (id, first_name, last_name, username, photo_url, created_at, last_seen, member_ok, member_checked_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?7, ?8)
     ON CONFLICT(id) DO UPDATE SET first_name = ?2, last_name = ?3, username = ?4, photo_url = ?5, last_seen = ?6, member_ok = ?7,
       member_checked_at = CASE WHEN ?8 > 0 THEN ?8 ELSE users.member_checked_at END`
  ).bind(user.id, user.first_name || '', user.last_name || '', user.username || '', user.photo_url || '', t, memberOk || admin ? 1 : 0,
    row?.member_ok === 1 && t - (row?.member_checked_at || 0) < MEMBER_TTL ? 0 : t).run();
  if (!memberOk && !admin) throw new HttpError(403, 'Приложение открыто только для участниц канала Forever Young Club');
  return { user, admin };
}

const body = async (req: Request) => ((await req.json().catch(() => ({}))) || {}) as any;
const asDir = (d: unknown): Dir => {
  if (!DIRS.includes(d as Dir)) throw new HttpError(400, 'Неизвестное направление');
  return d as Dir;
};

export async function memberRoutes(env: Env, req: Request, path: string, s: Session): Promise<Response | null> {
  const uid = s.user.id;
  const m = req.method;
  const today = dayOf(env);

  if (path === '/api/session' && m === 'POST') {
    await env.DB.prepare('INSERT OR IGNORE INTO visits (user_id, day) VALUES (?, ?)').bind(uid, today).run();
    const groups = JSON.parse((await env.DB.prepare("SELECT value FROM settings WHERE key = 'groups'").first<{ value: string }>())?.value || '[]');
    return json({
      user: { id: uid, firstName: s.user.first_name, photo: s.user.photo_url || '' },
      admin: s.admin,
      mediaToken: await signMediaToken(env, uid),
      channelLink: env.CHANNEL_LINK,
      groups,
      me: await profile(env, uid)
    });
  }

  if (path === '/api/me' && m === 'GET') return json(await profile(env, uid));

  if (path === '/api/action' && (m === 'POST' || m === 'DELETE')) {
    const dir = asDir((await body(req)).dir);
    if (m === 'POST') {
      const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM logs WHERE user_id = ? AND day = ? AND dir = ? AND source = 'action'").bind(uid, today, dir).first<{ n: number }>())?.n ?? 0;
      if (n >= ACTION_DAILY_LIMIT) throw new HttpError(429, `В этом направлении сегодня уже ${ACTION_DAILY_LIMIT} отметки. Завтра можно снова`);
      await env.DB.prepare("INSERT INTO logs (user_id, day, dir, points, source, created_at) VALUES (?, ?, ?, ?, 'action', ?)").bind(uid, today, dir, ACTION_POINTS, now()).run();
    } else {
      await env.DB.prepare("DELETE FROM logs WHERE id = (SELECT id FROM logs WHERE user_id = ? AND day = ? AND dir = ? AND source = 'action' ORDER BY id DESC LIMIT 1)").bind(uid, today, dir).run();
    }
    return json(await profile(env, uid));
  }

  let mt = path.match(/^\/api\/challenges\/([\w-]+)\/(join|leave|check)$/);
  if (mt && m === 'POST') {
    const [, id, op] = mt;
    const ch = await env.DB.prepare('SELECT * FROM challenges WHERE id = ?').bind(id).first<any>();
    if (!ch) throw new HttpError(404, 'Челлендж не найден');
    if (op === 'join') {
      if (!ch.open) throw new HttpError(400, 'Этот челлендж сейчас на паузе');
      await env.DB.prepare('INSERT OR IGNORE INTO memberships (user_id, challenge_id, joined_at) VALUES (?, ?, ?)').bind(uid, id, now()).run();
    } else if (op === 'leave') {
      await env.DB.prepare('DELETE FROM memberships WHERE user_id = ? AND challenge_id = ?').bind(uid, id).run();
    } else {
      const done = await env.DB.prepare("SELECT id FROM logs WHERE user_id = ? AND day = ? AND source = 'challenge' AND ref = ?").bind(uid, today, id).first();
      if (done) await env.DB.prepare("DELETE FROM logs WHERE user_id = ? AND day = ? AND source = 'challenge' AND ref = ?").bind(uid, today, id).run();
      else await env.DB.prepare("INSERT INTO logs (user_id, day, dir, points, source, ref, created_at) VALUES (?, ?, ?, ?, 'challenge', ?, ?)").bind(uid, today, ch.dir, ch.points, id, now()).run();
    }
    return json(await profile(env, uid));
  }

  if (path === '/api/library' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT id, title, text, sec, kind, tags, dur, file_id, file_size, r2_key, youtube, pinned, posted_at FROM materials WHERE hidden = 0 ORDER BY sort, id DESC').all<any>();
    return json(rows.results.map((r) => ({
      id: r.id, title: r.title, text: r.text, sec: r.sec, kind: r.kind, tags: JSON.parse(r.tags || '[]'), dur: r.dur, pinned: !!r.pinned,
      url: `${env.CHANNEL_LINK}/${r.id}`, youtube: r.youtube || '',
      playable: !!r.youtube || (r.kind === 'audio' || r.kind === 'video') && ((!!r.r2_key && !!env.AUDIO) || (!!r.file_id && r.file_size <= 20 * 1024 * 1024))
    })));
  }

  mt = path.match(/^\/api\/saved\/(\d+)$/);
  if (mt && m === 'POST') {
    const id = Number(mt[1]);
    const had = await env.DB.prepare('SELECT 1 FROM saved WHERE user_id = ? AND material_id = ?').bind(uid, id).first();
    if (had) await env.DB.prepare('DELETE FROM saved WHERE user_id = ? AND material_id = ?').bind(uid, id).run();
    else await env.DB.prepare('INSERT INTO saved (user_id, material_id, created_at) VALUES (?, ?, ?)').bind(uid, id, now()).run();
    return json(await profile(env, uid));
  }

  mt = path.match(/^\/api\/plays\/(\d+)$/);
  if (mt && m === 'POST') {
    const id = Number(mt[1]);
    const finished = !!(await body(req)).finished;
    const prev = await env.DB.prepare('SELECT finished FROM plays WHERE user_id = ? AND material_id = ?').bind(uid, id).first<{ finished: number }>();
    await env.DB.prepare('INSERT INTO plays (user_id, material_id, opened_at, finished) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET finished = MAX(finished, excluded.finished)')
      .bind(uid, id, now(), finished ? 1 : 0).run();
    let earned = 0;
    if (LISTEN_POINTS > 0 && finished && !prev?.finished) {
      await env.DB.prepare("INSERT INTO logs (user_id, day, dir, points, source, ref, created_at) VALUES (?, ?, 'energy', ?, 'listen', ?, ?)").bind(uid, today, LISTEN_POINTS, String(id), now()).run();
      earned = LISTEN_POINTS;
    }
    return json({ earned, me: earned ? await profile(env, uid) : null });
  }

  if (path === '/api/search-miss' && m === 'POST') {
    const q = String((await body(req)).q || '').trim().toLowerCase().slice(0, 60);
    if (q.length >= 3) await env.DB.prepare('INSERT INTO search_misses (q, created_at) VALUES (?, ?)').bind(q, now()).run();
    return json({ ok: true });
  }

  if (path === '/api/remind' && m === 'POST') {
    await env.DB.prepare('UPDATE users SET remind = ? WHERE id = ?').bind((await body(req)).on ? 1 : 0, uid).run();
    return json(await profile(env, uid));
  }

  if (path === '/api/chat' && m === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT m.id, m.user_id, m.text, m.reply_to, m.created_at, u.first_name, u.last_name, u.photo_url,
              r.text AS reply_text, ru.first_name AS reply_name
       FROM messages m JOIN users u ON u.id = m.user_id
       LEFT JOIN messages r ON r.id = m.reply_to AND r.deleted = 0
       LEFT JOIN users ru ON ru.id = r.user_id
       WHERE m.deleted = 0 ORDER BY m.id DESC LIMIT 100`
    ).all<any>();
    return json(rows.results.reverse().map((r) => ({
      id: r.id, mine: r.user_id === uid, author: [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Участница',
      photo: r.photo_url, isAuthor: isAdmin(env, r.user_id), text: r.text, at: r.created_at,
      quote: r.reply_text ? `${r.reply_name}: ${String(r.reply_text).slice(0, 60)}` : ''
    })));
  }

  if (path === '/api/chat' && m === 'POST') {
    const u = await env.DB.prepare('SELECT blocked FROM users WHERE id = ?').bind(uid).first<{ blocked: number }>();
    if (u?.blocked) throw new HttpError(403, 'Писать в чат сейчас нельзя');
    const b = await body(req);
    const text = String(b.text || '').trim().slice(0, 2000);
    if (!text) throw new HttpError(400, 'Пустое сообщение');
    await env.DB.prepare('INSERT INTO messages (user_id, text, reply_to, created_at) VALUES (?, ?, ?, ?)').bind(uid, text, b.replyTo ? Number(b.replyTo) : null, now()).run();
    return json({ ok: true });
  }

  mt = path.match(/^\/api\/chat\/(\d+)\/report$/);
  if (mt && m === 'POST') {
    await env.DB.prepare('INSERT OR IGNORE INTO reports (message_id, user_id, created_at) VALUES (?, ?, ?)').bind(Number(mt[1]), uid, now()).run();
    return json({ ok: true });
  }

  return null;
}

/** Streams a podcast from Telegram. The bot token stays here; the app only knows /api/media/<id>. */
export async function media(env: Env, req: Request, id: number): Promise<Response> {
  const uid = await checkMediaToken(env, new URL(req.url).searchParams.get('t') || '');
  if (!uid) return new Response('forbidden', { status: 403 });
  const row = await env.DB.prepare('SELECT file_id, mime, r2_key FROM materials WHERE id = ? AND hidden = 0').bind(id).first<{ file_id: string; mime: string; r2_key: string }>();
  if (row?.r2_key && env.AUDIO) return fromBucket(env, req, row.r2_key, row.mime);
  if (!row?.file_id) return new Response('not found', { status: 404 });
  const file = await tg<{ file_path: string }>(env, 'getFile', { file_id: row.file_id });
  const headers: Record<string, string> = {};
  const range = req.headers.get('range');
  if (range) headers.range = range;
  const upstream = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${file.file_path}`, { headers });
  const out = new Headers();
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('content-type', row.mime || upstream.headers.get('content-type') || 'application/octet-stream');
  out.set('cache-control', 'private, max-age=3600');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

/** Old podcasts live in the private R2 bucket. Supports seeking (Range requests). */
async function fromBucket(env: Env, req: Request, key: string, mime: string): Promise<Response> {
  const obj = await env.AUDIO!.get(key, { range: req.headers });
  if (!obj) return new Response('not found', { status: 404 });
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('content-type', mime || headers.get('content-type') || 'audio/ogg');
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'private, max-age=3600');
  const r = obj.range as { offset?: number; length?: number } | undefined;
  if (req.headers.get('range') && r && r.offset !== undefined) {
    const len = r.length ?? obj.size - r.offset;
    headers.set('content-range', `bytes ${r.offset}-${r.offset + len - 1}/${obj.size}`);
    headers.set('content-length', String(len));
    return new Response('body' in obj ? obj.body : null, { status: 206, headers });
  }
  headers.set('content-length', String(obj.size));
  return new Response('body' in obj ? obj.body : null, { headers });
}

export { tg };
