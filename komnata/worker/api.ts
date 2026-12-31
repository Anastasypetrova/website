import { HttpError, MAX_FILE, adminIds, getSetting, isAdmin, json, now, type Env } from './env';
import { canOpen, listen, personState, playable, settle, unlocks, userTz } from './game';
import { PERIODS, dayFor, dayNumber } from './logic';
import { checkMediaToken, isClubMember, signMediaToken, tg, verifyInitData, type TgUser } from './telegram';

export interface Session {
  user: TgUser;
  admin: boolean;
}

const MEMBER_TTL = 30 * 60 * 1000;

/** Who is calling: from Telegram's signed initData, plus a cached check that they are in the club channel. */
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
  const row = await env.DB.prepare('SELECT member_ok, member_checked_at FROM users WHERE id = ?').bind(user.id).first<{ member_ok: number; member_checked_at: number }>();
  const admin = isAdmin(env, user.id);
  const fresh = row?.member_ok === 1 && t - (row?.member_checked_at || 0) < MEMBER_TTL;
  let memberOk = fresh;
  if (!memberOk && !admin) memberOk = env.DEV_USER_ID ? true : await isClubMember(env, user.id).catch(() => false);
  await env.DB.prepare(
    `INSERT INTO users (id, first_name, last_name, username, created_at, last_seen, member_ok, member_checked_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7)
     ON CONFLICT(id) DO UPDATE SET first_name = ?2, last_name = ?3, username = ?4, last_seen = ?5, member_ok = ?6,
       member_checked_at = CASE WHEN ?7 > 0 THEN ?7 ELSE users.member_checked_at END`
  ).bind(user.id, user.first_name || '', user.last_name || '', user.username || '', t, memberOk || admin ? 1 : 0, fresh ? 0 : t).run();
  if (!memberOk && !admin) throw new HttpError(403, 'Комната открыта только для участников Самадхи Клуба', 'locked');
  return { user, admin };
}

const body = async (req: Request) => ((await req.json().catch(() => ({}))) || {}) as any;

async function medOrThrow(env: Env, uid: number, admin: boolean, id: string) {
  const m = await env.DB.prepare('SELECT id, title, kind, hidden, file_id, file_size, body FROM meditations WHERE id = ?').bind(id).first<any>();
  if (!m || (m.hidden && !admin)) throw new HttpError(404, 'Такой медитации нет');
  if (!canOpen(m.kind, await unlocks(env, uid), admin)) throw new HttpError(403, 'Эта комната пока закрыта');
  return m;
}

export async function memberRoutes(env: Env, req: Request, path: string, s: Session): Promise<Response | null> {
  const uid = s.user.id;
  const m = req.method;

  if (path === '/api/session' && m === 'POST') {
    const b = await body(req);
    const tz = Number(b.tz);
    if (Number.isFinite(tz) && tz >= -720 && tz <= 840) await env.DB.prepare('UPDATE users SET tz_min = ? WHERE id = ?').bind(Math.round(tz), uid).run();
    await env.DB.prepare('INSERT OR IGNORE INTO visits (user_id, day) VALUES (?, ?)').bind(uid, dayFor(await userTz(env, uid))).run();
    return json({
      user: { id: uid, firstName: s.user.first_name },
      admin: s.admin,
      mediaToken: await signMediaToken(env, uid),
      state: await personState(env, uid, s.admin)
    });
  }

  if (path === '/api/state' && m === 'GET') return json(await personState(env, uid, s.admin));

  // Take a meditation for N days.
  if (path === '/api/circles' && m === 'POST') {
    const b = await body(req);
    const period = Number(b.period);
    if (!PERIODS.includes(period)) throw new HttpError(400, 'Выбери срок: 7, 10, 14, 21 день или без срока');
    const med = await medOrThrow(env, uid, s.admin, String(b.med || ''));
    const today = dayFor(await userTz(env, uid));
    const alive = await settle(env, uid, today);
    if (alive.some((c) => c.med_id === med.id)) throw new HttpError(400, 'Ты уже в круге этой медитации');
    // already listened today before taking the circle: today counts as the first day
    const heard = await env.DB.prepare('SELECT 1 FROM marks WHERE user_id = ? AND med_id = ? AND day = ?').bind(uid, med.id, today).first();
    const r = await env.DB.prepare('INSERT INTO circles (user_id, med_id, period, start_day, done, last_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uid, med.id, period, today, heard ? 1 : 0, heard ? today : '', now()).run();
    if (heard) await env.DB.prepare('UPDATE marks SET circle_id = ? WHERE user_id = ? AND med_id = ? AND day = ?').bind(r.meta.last_row_id, uid, med.id, today).run();
    return json(await personState(env, uid, s.admin));
  }

  let mt = path.match(/^\/api\/circles\/(\d+)\/stop$/);
  if (mt && m === 'POST') {
    await env.DB.prepare("UPDATE circles SET status = 'stopped', ended_at = ? WHERE id = ? AND user_id = ? AND status = 'active'").bind(now(), Number(mt[1]), uid).run();
    return json(await personState(env, uid, s.admin));
  }

  // Listened to the end.
  mt = path.match(/^\/api\/listen\/([\w-]+)$/);
  if (mt && m === 'POST') {
    const med = await medOrThrow(env, uid, s.admin, mt[1]);
    if (!playable(med)) throw new HttpError(400, 'У этой практики пока нет ни аудио, ни текста');
    const result = await listen(env, uid, mt[1]);
    return json({ result, state: await personState(env, uid, s.admin) });
  }

  // The text of a text practice.
  mt = path.match(/^\/api\/text\/([\w-]+)$/);
  if (mt && m === 'GET') {
    const med = await medOrThrow(env, uid, s.admin, mt[1]);
    return json({ id: med.id, title: med.title, body: med.body || '' });
  }

  // Feedback in a room.
  mt = path.match(/^\/api\/feed\/([\w-]+)$/);
  if (mt && m === 'GET') {
    const rows = await env.DB.prepare(
      `SELECT p.id, p.user_id, p.feel, p.text, p.day_label, p.created_at, u.first_name,
              (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS hearts,
              EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?2) AS liked,
              EXISTS (SELECT 1 FROM reports r WHERE r.post_id = p.id AND r.user_id = ?2) AS reported
         FROM posts p JOIN users u ON u.id = p.user_id
        WHERE p.med_id = ?1 AND p.hidden = 0 AND u.feed_blocked = 0
        ORDER BY p.created_at DESC LIMIT 60`
    ).bind(mt[1], uid).all<any>();
    return json(rows.results.map((r) => ({
      id: r.id, name: r.first_name || 'Участник', feel: r.feel, text: r.text, day: r.day_label, at: r.created_at,
      hearts: r.hearts, liked: !!r.liked, reported: !!r.reported, mine: r.user_id === uid
    })));
  }
  if (mt && m === 'POST') {
    const med = await medOrThrow(env, uid, s.admin, mt[1]);
    const blocked = await env.DB.prepare('SELECT feed_blocked FROM users WHERE id = ?').bind(uid).first<{ feed_blocked: number }>();
    if (blocked?.feed_blocked) throw new HttpError(403, 'Писать в комнатах тебе сейчас нельзя');
    const b = await body(req);
    const feel = String(b.feel || '').slice(0, 40);
    const text = String(b.text || '').trim().slice(0, 600);
    if (!feel && !text) throw new HttpError(400, 'Напиши пару слов или выбери, как ты');
    const today = dayFor(await userTz(env, uid));
    const c = await env.DB.prepare("SELECT * FROM circles WHERE user_id = ? AND med_id = ? ORDER BY id DESC LIMIT 1").bind(uid, med.id).first<any>();
    const label = c && c.period && (c.status === 'active' || c.ended_at > now() - 86400000) ? `день ${Math.min(c.period, dayNumber(c, today))} из ${c.period}` : '';
    await env.DB.prepare('INSERT INTO posts (user_id, med_id, feel, text, day_label, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid, med.id, feel, text, label, now()).run();
    return json({ ok: true });
  }

  mt = path.match(/^\/api\/posts\/(\d+)\/(like|report|delete)$/);
  if (mt && m === 'POST') {
    const id = Number(mt[1]);
    if (mt[2] === 'like') {
      const had = await env.DB.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').bind(id, uid).run();
      if (!had.meta.changes) await env.DB.prepare('INSERT OR IGNORE INTO likes (post_id, user_id) VALUES (?, ?)').bind(id, uid).run();
    } else if (mt[2] === 'report') {
      await env.DB.prepare('INSERT OR IGNORE INTO reports (post_id, user_id, created_at) VALUES (?, ?, ?)').bind(id, uid, now()).run();
    } else {
      await env.DB.prepare('UPDATE posts SET hidden = 1 WHERE id = ? AND user_id = ?').bind(id, uid).run();
    }
    return json({ ok: true });
  }

  if (path === '/api/settings' && m === 'POST') {
    const b = await body(req);
    if (b.time !== undefined) {
      const t = String(b.time);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new HttpError(400, 'Напиши время как 19:30');
      await env.DB.prepare('UPDATE users SET remind_time = ? WHERE id = ?').bind(t, uid).run();
    }
    if (b.mode !== undefined) {
      if (!['on', 'paused', 'off'].includes(b.mode)) throw new HttpError(400, 'Не понимаю');
      await env.DB.prepare('UPDATE users SET remind = ? WHERE id = ?').bind(b.mode, uid).run();
    }
    return json(await personState(env, uid, s.admin));
  }

  // «Рассвет»: one question to Anastasia for every 21-day circle. Goes to her in the bot; her reply comes back to the person.
  if (path === '/api/questions' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT id, text, answer, created_at, answered_at FROM questions WHERE user_id = ? ORDER BY id DESC').bind(uid).all();
    return json(rows.results);
  }
  if (path === '/api/questions' && m === 'POST') {
    const u = await unlocks(env, uid);
    if (!u.questionsLeft) throw new HttpError(403, 'Вопрос открывается за круг в 21 день без пропусков');
    const text = String((await body(req)).text || '').trim().slice(0, 1500);
    if (text.length < 5) throw new HttpError(400, 'Напиши свой вопрос');
    const r = await env.DB.prepare('INSERT INTO questions (user_id, text, created_at) VALUES (?, ?, ?)').bind(uid, text, now()).run();
    const qid = Number(r.meta.last_row_id);
    const who = [s.user.first_name, s.user.last_name].filter(Boolean).join(' ') + (s.user.username ? ` @${s.user.username}` : '');
    for (const admin of adminIds(env)) {
      try {
        const sent = await tg<{ message_id: number }>(env, 'sendMessage', {
          chat_id: admin,
          text: `🌅 Вопрос за «Рассвет» от ${who}:\n\n${text}\n\nОтветь на это сообщение (текстом или голосом), и ответ уйдёт человеку.`
        });
        await env.DB.prepare('INSERT OR REPLACE INTO relay (admin_msg_id, user_id, question_id, created_at) VALUES (?, ?, ?, ?)').bind(sent.message_id, uid, qid, now()).run();
      } catch (e) {
        console.error('question to admin failed', e);
      }
    }
    return json({ ok: true, state: await personState(env, uid, s.admin) });
  }

  return null;
}

/** Audio for the player: /api/media/<meditation id or reward7>?t=<media token>. The <audio> tag cannot send headers. */
export async function media(env: Env, req: Request, id: string): Promise<Response> {
  const uid = await checkMediaToken(env, new URL(req.url).searchParams.get('t') || '');
  if (!uid) return new Response('forbidden', { status: 403 });
  const admin = isAdmin(env, uid);
  let file: { file_id: string; file_size: number; mime: string } | null = null;
  if (id === 'reward7') {
    if (!admin && !(await unlocks(env, uid)).candle) return new Response('forbidden', { status: 403 });
    const raw = await getSetting(env, 'reward7_file');
    file = raw ? JSON.parse(raw) : null;
  } else {
    const m = await env.DB.prepare('SELECT file_id, file_size, mime, kind, hidden FROM meditations WHERE id = ?').bind(id).first<any>();
    if (!m || (m.hidden && !admin)) return new Response('not found', { status: 404 });
    if (!canOpen(m.kind, await unlocks(env, uid), admin)) return new Response('forbidden', { status: 403 });
    file = m;
  }
  if (!file?.file_id) return new Response('not found', { status: 404 });
  if (file.file_size > MAX_FILE) return new Response('too big', { status: 413 });
  return streamFile(env, req, file.file_id, file.mime);
}

/** The file stays in Telegram; the worker passes it through, with seeking (Range). */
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
  out.set('content-type', mime || upstream.headers.get('content-type') || 'audio/mpeg');
  out.set('cache-control', 'private, max-age=3600');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
