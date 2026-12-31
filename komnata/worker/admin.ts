import { HttpError, MAX_FILE, formatDuration, getSetting, json, now, setSetting, type Env } from './env';
import { hasAudio, loadMeds, playable } from './game';
import { LEVELS, addDays, dayFor, levelOf } from './logic';
import { tg } from './telegram';
import type { Session } from './api';

const body = async (req: Request) => ((await req.json().catch(() => ({}))) || {}) as any;

const SECTIONS = ['author', 'podcast', 'day', 'other'];
const SCENES = ['sost', 'lubov', 'tibet', 'konc', 'somn', 'rebenok', 'chashi', 'telo', 'izobilie', 'doverie', 'opora', 'secret', 'nidra', 'breath', 'gong', 'rassvet'];

/** Everything under /api/admin, only for the ids in ADMIN_IDS. */
export async function adminRoutes(env: Env, req: Request, path: string, s: Session): Promise<Response | null> {
  if (!path.startsWith('/api/admin/')) return null;
  if (!s.admin) throw new HttpError(403, 'Только для Анастасии');
  const m = req.method;
  const today = dayFor(180);

  if (path === '/api/admin/stats' && m === 'GET') {
    const period = new URL(req.url).searchParams.get('period') || 'week';
    const days = period === 'day' ? 1 : period === 'month' ? 30 : 7;
    const from = addDays(today, -(days - 1));
    const since = now() - days * 86400000;
    const one = async (sql: string, ...args: unknown[]) => (await env.DB.prepare(sql).bind(...args).first<{ n: number }>())?.n || 0;
    const [listened, active, done, broken, users, opened, top, perUser, questions, reports] = await Promise.all([
      one('SELECT COUNT(DISTINCT user_id) AS n FROM marks WHERE day >= ?', from),
      one("SELECT COUNT(*) AS n FROM circles WHERE status = 'active'"),
      one("SELECT COUNT(*) AS n FROM circles WHERE status = 'done' AND ended_at >= ?", since),
      one("SELECT COUNT(*) AS n FROM circles WHERE status = 'broken' AND ended_at >= ?", since),
      one('SELECT COUNT(*) AS n FROM users WHERE member_ok = 1'),
      one('SELECT COUNT(DISTINCT user_id) AS n FROM visits WHERE day >= ?', from),
      env.DB.prepare(
        `SELECT m.id, m.title, m.author_id, COUNT(k.user_id) AS n FROM meditations m JOIN marks k ON k.med_id = m.id
          WHERE k.day >= ? GROUP BY m.id ORDER BY n DESC LIMIT 8`
      ).bind(from).all<{ id: string; title: string; author_id: number; n: number }>(),
      env.DB.prepare('SELECT COUNT(DISTINCT day) AS d FROM marks GROUP BY user_id').all<{ d: number }>(),
      one("SELECT COUNT(*) AS n FROM questions WHERE answered_at = 0"),
      one('SELECT COUNT(DISTINCT r.post_id) AS n FROM reports r JOIN posts p ON p.id = r.post_id WHERE p.reviewed = 0 AND p.hidden = 0')
    ]);
    const counts = LEVELS.map(() => 0);
    perUser.results.forEach((r) => { counts[levelOf(r.d)]++; });
    const totalLv = counts.reduce((a, b) => a + b, 0) || 1;
    return json({
      listened, active, done, broken, users, opened,
      top: top.results.map((t) => ({ title: t.title, n: t.n, author: !!t.author_id })),
      levels: LEVELS.map((l, i) => ({ name: l.name, n: counts[i], pct: Math.round((counts[i] / totalLv) * 100) })),
      badges: { questions, reports }
    });
  }

  if (path === '/api/admin/meds' && m === 'GET') {
    const [meds, authors, uploads, people] = await Promise.all([
      loadMeds(env, true),
      env.DB.prepare('SELECT * FROM authors ORDER BY sort, id').all(),
      env.DB.prepare('SELECT * FROM uploads WHERE used = 0 ORDER BY id DESC LIMIT 20').all<any>(),
      env.DB.prepare('SELECT med_id, COUNT(*) AS n FROM marks WHERE day = ? GROUP BY med_id').bind(today).all<{ med_id: string; n: number }>()
    ]);
    const todayN = Object.fromEntries(people.results.map((r) => [r.med_id, r.n]));
    return json({
      meds: meds.map((x) => ({
        id: x.id, title: x.title, about: x.about, kind: x.kind, section: x.section, body: x.body, scene: x.scene, authorId: x.author_id, authorName: x.author_name || '',
        hidden: !!x.hidden, audio: !!x.file_id, hasAudio: hasAudio(x), playable: playable(x), tooBig: x.file_size > MAX_FILE, dur: formatDuration(x.duration), today: todayN[x.id] || 0
      })),
      authors: authors.results,
      uploads: uploads.results.map((u) => ({ id: u.id, name: u.name, dur: formatDuration(u.duration), tooBig: u.file_size > MAX_FILE, at: u.created_at })),
      scenes: SCENES
    });
  }

  // Create or change a meditation. With upload: put that audio file on it.
  if (path === '/api/admin/meds' && m === 'POST') {
    const b = await body(req);
    const title = String(b.title || '').trim().slice(0, 120);
    if (!title) throw new HttpError(400, 'Напиши название');
    const scene = SCENES.includes(b.scene) ? b.scene : 'izobilie';
    const authorId = Number(b.authorId) || 0;
    const about = String(b.about || '').trim().slice(0, 600);
    const text = String(b.body || '').trim().slice(0, 20000);
    const section = SECTIONS.includes(b.section) ? b.section : authorId ? 'other' : 'author';
    let id = String(b.id || '');
    if (id) {
      const ex = await env.DB.prepare('SELECT id FROM meditations WHERE id = ?').bind(id).first();
      if (!ex) throw new HttpError(404, 'Такой медитации нет');
      await env.DB.prepare('UPDATE meditations SET title = ?, about = ?, author_id = ?, scene = ?, section = ?, body = ? WHERE id = ?').bind(title, about, authorId, scene, section, text, id).run();
    } else {
      id = 'm' + Date.now().toString(36);
      const sort = (await env.DB.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM meditations').first<{ s: number }>())?.s || 0;
      await env.DB.prepare('INSERT INTO meditations (id, title, about, author_id, kind, section, body, scene, sort, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, title, about, authorId, 'room', section, text, scene, sort, now()).run();
    }
    if (b.uploadId) {
      const up = await env.DB.prepare('SELECT * FROM uploads WHERE id = ?').bind(Number(b.uploadId)).first<any>();
      if (!up) throw new HttpError(404, 'Файл не найден');
      await env.DB.prepare('UPDATE meditations SET file_id = ?, file_size = ?, mime = ?, duration = ? WHERE id = ?').bind(up.file_id, up.file_size, up.mime, up.duration, id).run();
      await env.DB.prepare('UPDATE uploads SET used = 1 WHERE id = ?').bind(up.id).run();
    }
    return json({ ok: true, id });
  }

  let mt = path.match(/^\/api\/admin\/meds\/([\w-]+)\/(hide|show)$/);
  if (mt && m === 'POST') {
    await env.DB.prepare('UPDATE meditations SET hidden = ? WHERE id = ?').bind(mt[2] === 'hide' ? 1 : 0, mt[1]).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/authors' && m === 'POST') {
    const b = await body(req);
    const name = String(b.name || '').trim().slice(0, 60);
    if (!name) throw new HttpError(400, 'Напиши имя автора');
    const role = String(b.role || '').trim().slice(0, 80);
    const color = /^#[0-9A-Fa-f]{6}$/.test(b.color || '') ? b.color : '#6F8FB8';
    if (b.id) await env.DB.prepare('UPDATE authors SET name = ?, role = ?, color = ? WHERE id = ?').bind(name, role, color, Number(b.id)).run();
    else await env.DB.prepare('INSERT INTO authors (name, role, color, sort) VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort), 0) + 1 FROM authors))').bind(name, role, color).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/rewards' && m === 'GET') {
    const [counts, candle, meds, questions] = await Promise.all([
      env.DB.prepare('SELECT period, COUNT(*) AS n FROM rewards GROUP BY period').all<{ period: number; n: number }>(),
      getSetting(env, 'reward7_file'),
      env.DB.prepare("SELECT id, kind, title, file_id, file_size, duration FROM meditations WHERE kind IN ('bonus', 'secret')").all<any>(),
      env.DB.prepare(
        `SELECT q.id, q.text, q.created_at, u.first_name, u.username FROM questions q JOIN users u ON u.id = q.user_id
          WHERE q.answered_at = 0 ORDER BY q.id`
      ).all<any>()
    ]);
    const n = (p: number) => counts.results.find((r) => r.period === p)?.n || 0;
    const medFile = (kind: string) => {
      const x = meds.results.find((r) => r.kind === kind);
      return x ? { id: x.id, title: x.title, ready: hasAudio(x), dur: formatDuration(x.duration) } : null;
    };
    const c = candle ? JSON.parse(candle) : null;
    return json({
      counts: { 7: n(7), 10: n(10), 14: n(14), 21: n(21) },
      candle: c ? { name: c.name || 'аудио', dur: formatDuration(c.duration || 0) } : null,
      bonus: medFile('bonus'),
      secret: medFile('secret'),
      questions: questions.results.map((q) => ({ id: q.id, text: q.text, at: q.created_at, name: q.first_name + (q.username ? ` @${q.username}` : '') }))
    });
  }

  // Put an uploaded file on a reward: candle (7 days), or the bonus / secret meditations.
  if (path === '/api/admin/rewards/file' && m === 'POST') {
    const b = await body(req);
    const up = await env.DB.prepare('SELECT * FROM uploads WHERE id = ?').bind(Number(b.uploadId)).first<any>();
    if (!up) throw new HttpError(404, 'Файл не найден');
    if (b.slot === 'candle') {
      await setSetting(env, 'reward7_file', JSON.stringify({ file_id: up.file_id, file_size: up.file_size, mime: up.mime, duration: up.duration, name: up.name }));
    } else if (b.slot === 'bonus' || b.slot === 'secret') {
      await env.DB.prepare('UPDATE meditations SET file_id = ?, file_size = ?, mime = ?, duration = ? WHERE kind = ?').bind(up.file_id, up.file_size, up.mime, up.duration, b.slot).run();
    } else throw new HttpError(400, 'Не понимаю, куда положить файл');
    await env.DB.prepare('UPDATE uploads SET used = 1 WHERE id = ?').bind(up.id).run();
    return json({ ok: true });
  }

  mt = path.match(/^\/api\/admin\/questions\/(\d+)\/answer$/);
  if (mt && m === 'POST') {
    const text = String((await body(req)).text || '').trim().slice(0, 3000);
    if (!text) throw new HttpError(400, 'Напиши ответ');
    const q = await env.DB.prepare('SELECT * FROM questions WHERE id = ?').bind(Number(mt[1])).first<any>();
    if (!q) throw new HttpError(404, 'Вопрос не найден');
    await tg(env, 'sendMessage', { chat_id: q.user_id, text: `🌅 Ответ Анастасии на твой вопрос:\n\n${text}`, protect_content: true });
    await env.DB.prepare('UPDATE questions SET answer = ?, answered_at = ? WHERE id = ?').bind(text, now(), q.id).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/feed' && m === 'GET') {
    const [reports, posts] = await Promise.all([
      env.DB.prepare(
        `SELECT p.id, p.user_id, p.feel, p.text, m.title AS room, u.first_name, COUNT(r.user_id) AS flags
           FROM posts p JOIN reports r ON r.post_id = p.id JOIN users u ON u.id = p.user_id LEFT JOIN meditations m ON m.id = p.med_id
          WHERE p.reviewed = 0 AND p.hidden = 0 GROUP BY p.id ORDER BY flags DESC`
      ).all<any>(),
      env.DB.prepare(
        `SELECT p.id, p.user_id, p.feel, p.text, p.created_at, m.title AS room, u.first_name,
                (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS hearts
           FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN meditations m ON m.id = p.med_id
          WHERE p.hidden = 0 ORDER BY p.id DESC LIMIT 40`
      ).all<any>()
    ]);
    const view = (p: any) => ({ id: p.id, userId: p.user_id, name: p.first_name || 'Участник', room: p.room || '', feel: p.feel, text: p.text, hearts: p.hearts || 0, flags: p.flags || 0 });
    return json({ reports: reports.results.map(view), posts: posts.results.map(view) });
  }

  mt = path.match(/^\/api\/admin\/posts\/(\d+)\/(hide|keep|block)$/);
  if (mt && m === 'POST') {
    const id = Number(mt[1]);
    if (mt[2] === 'keep') await env.DB.prepare('UPDATE posts SET reviewed = 1 WHERE id = ?').bind(id).run();
    else await env.DB.prepare('UPDATE posts SET hidden = 1, reviewed = 1 WHERE id = ?').bind(id).run();
    if (mt[2] === 'block') await env.DB.prepare('UPDATE users SET feed_blocked = 1 WHERE id = (SELECT user_id FROM posts WHERE id = ?)').bind(id).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/remind' && m === 'POST') {
    const b = await body(req);
    await setSetting(env, 'remind_enabled', b.on ? '1' : '0');
    return json({ ok: true });
  }

  return null;
}
