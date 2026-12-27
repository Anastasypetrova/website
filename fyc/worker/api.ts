import { ACTION_DAILY_LIMIT, ACTION_POINTS, DIRS, HttpError, LISTEN_POINTS, dayOf, isAdmin, json, now, type Dir, type Env } from './env';
import { profile } from './game';
import { foodRoutes } from './food';
import { questionRoutes } from './questions';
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
  if (!memberOk && !admin) throw new HttpError(403, 'Приложение открыто только для подписчиков канала Forever Young Club');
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
      chat: await chatInfo(env),
      groups,
      me: await profile(env, uid)
    });
  }

  if (path === '/api/me' && m === 'GET') return json(await profile(env, uid));

  if (path === '/api/questions') {
    const r = await questionRoutes(env, req, path, s.user);
    if (r) return r;
  }

  if (path.startsWith('/api/food')) {
    const r = await foodRoutes(env, req, path, uid);
    if (r) return r;
  }

  if (path === '/api/action' && (m === 'POST' || m === 'DELETE')) {
    const b = await body(req);
    const dir = asDir(b.dir);
    const ref = String(b.ref || '').slice(0, 60);
    if (m === 'POST') {
      const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM logs WHERE user_id = ? AND day = ? AND dir = ? AND source = 'action'").bind(uid, today, dir).first<{ n: number }>())?.n ?? 0;
      if (n >= ACTION_DAILY_LIMIT) throw new HttpError(429, `В этом направлении сегодня уже ${ACTION_DAILY_LIMIT} отметки. Завтра можно снова`);
      await env.DB.prepare("INSERT INTO logs (user_id, day, dir, points, source, ref, created_at) VALUES (?, ?, ?, ?, 'action', ?, ?)").bind(uid, today, dir, ACTION_POINTS, ref, now()).run();
    } else {
      await env.DB.prepare("DELETE FROM logs WHERE id = (SELECT id FROM logs WHERE user_id = ? AND day = ? AND dir = ? AND source = 'action' ORDER BY id DESC LIMIT 1)").bind(uid, today, dir).run();
    }
    return json(await profile(env, uid));
  }

  // personal items per direction: what fills this member up
  if (path === '/api/my-items' && m === 'GET') {
    const r = await env.DB.prepare('SELECT id, dir, text FROM my_items WHERE user_id = ? ORDER BY id').bind(uid).all();
    return json(r.results);
  }
  if (path === '/api/my-items' && m === 'POST') {
    const b = await body(req);
    const dir = asDir(b.dir);
    const text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (text.length < 2) throw new HttpError(400, 'Напиши пару слов');
    const n = (await env.DB.prepare('SELECT COUNT(*) AS n FROM my_items WHERE user_id = ?').bind(uid).first<{ n: number }>())?.n ?? 0;
    if (n >= 30) throw new HttpError(400, 'Своих пунктов уже 30, это максимум. Удали ненужный');
    await env.DB.prepare('INSERT INTO my_items (user_id, dir, text, created_at) VALUES (?, ?, ?, ?)').bind(uid, dir, text, now()).run();
    const r = await env.DB.prepare('SELECT id, dir, text FROM my_items WHERE user_id = ? ORDER BY id').bind(uid).all();
    return json(r.results);
  }
  const mi = path.match(/^\/api\/my-items\/(\d+)$/);
  if (mi && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM my_items WHERE id = ? AND user_id = ?').bind(Number(mi[1]), uid).run();
    const r = await env.DB.prepare('SELECT id, dir, text FROM my_items WHERE user_id = ? ORDER BY id').bind(uid).all();
    return json(r.results);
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
    const admin = isAdmin(env, uid);
    const before = Number(new URL(req.url).searchParams.get('before')) || 0;
    const rows = await env.DB.prepare(
      `SELECT g.*, a.file_id AS avatar FROM group_msgs g LEFT JOIN group_avatars a ON a.user_id = g.user_id
       WHERE ${admin ? '1' : 'g.hidden = 0'} ${before ? 'AND g.msg_id < ?' : ''} ORDER BY g.msg_id DESC LIMIT 80`
    ).bind(...(before ? [before] : [])).all<any>();
    const ids = rows.results.map((r) => r.msg_id);
    const reacts = ids.length
      ? await env.DB.prepare(
          `SELECT msg_id, emoji, COUNT(*) AS n, MAX(user_id = ?) AS mine FROM group_reacts WHERE msg_id IN (${ids.map(() => '?').join(',')})
           GROUP BY msg_id, emoji ORDER BY n DESC`
        ).bind(uid, ...ids).all<any>()
      : { results: [] as any[] };
    const byMsg = new Map<number, { e: string; n: number; mine: boolean }[]>();
    for (const r of reacts.results) {
      if (!byMsg.has(r.msg_id)) byMsg.set(r.msg_id, []);
      byMsg.get(r.msg_id)!.push({ e: r.emoji, n: r.n, mine: !!r.mine });
    }
    return json({
      more: rows.results.length === 80,
      items: rows.results.reverse().map((r) => ({
        id: r.msg_id, uid: r.user_id || 0, mine: r.user_id === uid, author: r.name, isAuthor: !!r.is_author, text: r.text, kind: r.kind,
        file: !!r.file_id, dur: r.dur || 0, at: r.at, hidden: !!r.hidden, avatar: !!r.avatar,
        replyTo: r.reply_to || 0, replyName: r.reply_name || '', replyText: r.reply_text || '',
        entities: r.entities ? JSON.parse(r.entities) : [], extra: r.extra ? JSON.parse(r.extra) : {},
        album: r.album || '', fwd: r.fwd || '', edited: !!r.edited, reacts: mergeReacts(r.hist_reacts, byMsg.get(r.msg_id) || [])
      }))
    });
  }

  mt = path.match(/^\/api\/chat\/(\d+)\/(hide|show)$/);
  if (mt && m === 'POST') {
    if (!isAdmin(env, uid)) throw new HttpError(403, 'Только для Анастасии');
    await env.DB.prepare('UPDATE group_msgs SET hidden = ? WHERE msg_id = ?').bind(mt[2] === 'hide' ? 1 : 0, Number(mt[1])).run();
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
  return streamFile(env, req, row.file_id, row.mime);
}

/** Profile photo of a chat member: /api/avatar/<user>?t=<media token> */
export async function avatarFile(env: Env, req: Request, userId: number): Promise<Response> {
  const uid = await checkMediaToken(env, new URL(req.url).searchParams.get('t') || '');
  if (!uid) return new Response('forbidden', { status: 403 });
  const row = await env.DB.prepare('SELECT file_id FROM group_avatars WHERE user_id = ?').bind(userId).first<{ file_id: string }>();
  if (!row?.file_id) return new Response('not found', { status: 404 });
  const res = await streamFile(env, req, row.file_id, 'image/jpeg');
  res.headers.set('cache-control', 'private, max-age=86400');
  return res;
}

/** Photo or voice message from the club chat: /api/gfile/<msg>?t=<media token> */
export async function groupFile(env: Env, req: Request, msgId: number): Promise<Response> {
  const uid = await checkMediaToken(env, new URL(req.url).searchParams.get('t') || '');
  if (!uid) return new Response('forbidden', { status: 403 });
  const row = await env.DB.prepare('SELECT file_id, mime FROM group_msgs WHERE msg_id = ? AND hidden = 0').bind(msgId).first<{ file_id: string; mime: string }>();
  if (!row?.file_id) return new Response('not found', { status: 404 });
  return streamFile(env, req, row.file_id, row.mime);
}

async function streamFile(env: Env, req: Request, fileId: string, mime: string): Promise<Response> {
  const file = await tg<{ file_path: string }>(env, 'getFile', { file_id: fileId });
  const headers: Record<string, string> = {};
  const range = req.headers.get('range');
  if (range) headers.range = range;
  const upstream = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${file.file_path}`, { headers });
  const out = new Headers();
  for (const h of ['content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('content-type', mime || upstream.headers.get('content-type') || 'application/octet-stream');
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

/** Where the club chat lives in Telegram, for the app's buttons. */
async function chatInfo(env: Env) {
  const r = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('group_id', 'group_link')").all<{ key: string; value: string }>();
  const v = Object.fromEntries(r.results.map((x) => [x.key, x.value]));
  const id = String(v.group_id || '').replace(/^-100/, '');
  return { link: v.group_link || '', base: id ? `https://t.me/c/${id}` : '' };
}

/** Reaction counts from the history export plus the ones the bot has seen since. */
function mergeReacts(hist: string | null, live: { e: string; n: number; mine: boolean }[]) {
  if (!hist) return live;
  const out = new Map<string, { e: string; n: number; mine: boolean }>();
  for (const h of JSON.parse(hist) as { e: string; n: number }[]) out.set(h.e, { e: h.e, n: h.n, mine: false });
  for (const l of live) {
    const o = out.get(l.e);
    out.set(l.e, o ? { e: l.e, n: o.n + l.n, mine: l.mine } : l);
  }
  return [...out.values()].sort((a, b) => b.n - a.n);
}
