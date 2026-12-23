import { addDays, DIRS, HttpError, dayOf, json, now, type Env } from './env';
import { DIR_LABEL, streakFrom } from './game';
import { backfillAudio } from './bot';
import type { Session } from './api';

const body = async (req: Request) => ((await req.json().catch(() => ({}))) || {}) as any;
const num = async <T = number>(stmt: D1PreparedStatement) => ((await stmt.first<{ n: T }>())?.n ?? 0) as T;

async function stats(env: Env, period: string) {
  const today = dayOf(env);
  const days = period === 'today' ? 1 : period === 'month' ? 30 : 7;
  const from = addDays(today, -(days - 1));
  const fromMs = now() - days * 86400000;
  const DB = env.DB;

  const [opened, members, joins, leaves, acts, byDir, chart, top, misses, streakRows] = await Promise.all([
    num(DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM visits WHERE day >= ?').bind(from)),
    num(DB.prepare('SELECT COUNT(*) AS n FROM users WHERE member_ok = 1')),
    num(DB.prepare("SELECT COUNT(*) AS n FROM member_events WHERE kind = 'join' AND at >= ?").bind(fromMs)),
    num(DB.prepare("SELECT COUNT(*) AS n FROM member_events WHERE kind = 'leave' AND at >= ?").bind(fromMs)),
    num(DB.prepare('SELECT COUNT(*) AS n FROM logs WHERE day >= ?').bind(from)),
    DB.prepare('SELECT dir, COUNT(*) AS n FROM logs WHERE day >= ? GROUP BY dir').bind(from).all<{ dir: string; n: number }>(),
    DB.prepare('SELECT day, COUNT(*) AS n FROM visits WHERE day >= ? GROUP BY day').bind(addDays(today, -6)).all<{ day: string; n: number }>(),
    DB.prepare(
      `SELECT m.id, m.title, COUNT(*) AS opens, SUM(p.finished) AS fin FROM plays p JOIN materials m ON m.id = p.material_id
       WHERE p.opened_at >= ? GROUP BY m.id ORDER BY opens DESC LIMIT 5`
    ).bind(fromMs).all<{ id: number; title: string; opens: number; fin: number }>(),
    DB.prepare('SELECT q, COUNT(*) AS n FROM search_misses WHERE created_at >= ? GROUP BY q ORDER BY n DESC LIMIT 8').bind(now() - 30 * 86400000).all<{ q: string; n: number }>(),
    DB.prepare(
      `SELECT l.user_id, l.day, u.first_name, u.last_name FROM (SELECT DISTINCT user_id, day FROM logs WHERE day >= ?) l
       JOIN users u ON u.id = l.user_id`
    ).bind(addDays(today, -120)).all<{ user_id: number; day: string; first_name: string; last_name: string }>()
  ]);

  const totalDir = byDir.results.reduce((a, r) => a + r.n, 0) || 1;
  const dirs = DIRS.map((d) => {
    const n = byDir.results.find((r) => r.dir === d)?.n || 0;
    return { dir: d, label: DIR_LABEL[d], n, pct: Math.round((n / totalDir) * 100) };
  }).sort((a, b) => b.n - a.n);

  const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const chartDays = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i - 6);
    return { day: d, label: WD[new Date(d + 'T00:00:00Z').getUTCDay()], n: chart.results.find((r) => r.day === d)?.n || 0 };
  });

  const perUser = new Map<number, { name: string; days: Set<string> }>();
  for (const r of streakRows.results) {
    if (!perUser.has(r.user_id)) perUser.set(r.user_id, { name: [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Участница', days: new Set() });
    perUser.get(r.user_id)!.days.add(r.day);
  }
  const streaks = [...perUser.entries()].map(([id, v]) => ({ id, name: v.name, streak: streakFrom(v.days, today) }))
    .filter((s) => s.streak > 0).sort((a, b) => b.streak - a.streak);

  return {
    opened, members, joins, leaves, acts, dirs, chart: chartDays,
    top: top.results.map((t) => ({ id: t.id, title: t.title, opens: t.opens, finishedPct: t.opens ? Math.round(((t.fin || 0) / t.opens) * 100) : 0 })),
    misses: misses.results,
    streaks: streaks.slice(0, 10),
    streaks21: streaks.filter((s) => s.streak >= 21)
  };
}

export async function adminRoutes(env: Env, req: Request, path: string, s: Session): Promise<Response | null> {
  if (!path.startsWith('/api/admin/')) return null;
  if (!s.admin) throw new HttpError(403, 'Только для Анастасии');
  const m = req.method;
  const DB = env.DB;

  if (path === '/api/admin/stats' && m === 'GET') {
    return json(await stats(env, new URL(req.url).searchParams.get('period') || 'week'));
  }

  if (path === '/api/admin/materials' && m === 'GET') {
    const rows = await DB.prepare('SELECT id, title, text, sec, kind, tags, dur, file_id, pinned, hidden, is_new, posted_at FROM materials ORDER BY is_new DESC, sort, id DESC').all<any>();
    const plays = await DB.prepare('SELECT material_id, COUNT(*) AS opens, SUM(finished) AS fin FROM plays GROUP BY material_id').all<{ material_id: number; opens: number; fin: number }>();
    const pm = new Map(plays.results.map((p) => [p.material_id, p]));
    return json(rows.results.map((r) => ({
      id: r.id, title: r.title, text: r.text, sec: r.sec, kind: r.kind, tags: JSON.parse(r.tags || '[]'), dur: r.dur,
      hasFile: !!r.file_id, pinned: !!r.pinned, hidden: !!r.hidden, isNew: !!r.is_new, postedAt: r.posted_at,
      opens: pm.get(r.id)?.opens || 0, finished: pm.get(r.id)?.fin || 0, url: `${env.CHANNEL_LINK}/${r.id}`
    })));
  }

  let mt = path.match(/^\/api\/admin\/materials\/(\d+)$/);
  if (mt && m === 'PUT') {
    const b = await body(req);
    const sec = ['podcast', 'live', 'practice', 'film', 'text'].includes(b.sec) ? b.sec : 'podcast';
    const tags = Array.isArray(b.tags) ? b.tags.map((t: unknown) => String(t).replace(/^#/, '').toLowerCase()).slice(0, 12) : [];
    await DB.prepare('UPDATE materials SET title = ?, text = ?, sec = ?, tags = ?, pinned = ?, hidden = ?, is_new = 0 WHERE id = ?')
      .bind(String(b.title || '').slice(0, 120), String(b.text || '').slice(0, 1000), sec, JSON.stringify(tags), b.pinned ? 1 : 0, b.hidden ? 1 : 0, Number(mt[1])).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/backfill-audio' && m === 'POST') {
    return json(await backfillAudio(env, s.user.id));
  }

  if (path === '/api/admin/challenges' && m === 'GET') {
    const today = dayOf(env);
    const rows = await DB.prepare('SELECT * FROM challenges ORDER BY sort, created_at').all<any>();
    const out = [];
    for (const c of rows.results) {
      const members = await num(DB.prepare('SELECT COUNT(*) AS n FROM memberships WHERE challenge_id = ?').bind(c.id));
      const todayN = await num(DB.prepare("SELECT COUNT(DISTINCT user_id) AS n FROM logs WHERE source = 'challenge' AND ref = ? AND day = ?").bind(c.id, today));
      const rs = await DB.prepare("SELECT user_id, day FROM logs WHERE source = 'challenge' AND ref = ? AND day >= ?").bind(c.id, addDays(today, -120)).all<{ user_id: number; day: string }>();
      const per = new Map<number, Set<string>>();
      for (const r of rs.results) (per.get(r.user_id) || per.set(r.user_id, new Set()).get(r.user_id)!).add(r.day);
      const st = [...per.values()].map((d) => streakFrom(d, today));
      out.push({
        id: c.id, name: c.name, rule: c.rule, task: c.task, days: c.days, dir: c.dir, dirLabel: DIR_LABEL[c.dir as keyof typeof DIR_LABEL],
        points: c.points, group: c.group_url, open: !!c.open, members, today: todayN,
        avgStreak: st.length ? Math.round(st.reduce((a, b) => a + b, 0) / st.length) : 0
      });
    }
    const remind = await DB.prepare("SELECT key, value FROM settings WHERE key IN ('remind_enabled', 'remind_text')").all<{ key: string; value: string }>();
    const get = (k: string) => remind.results.find((r) => r.key === k)?.value || '';
    return json({ challenges: out, remind: { on: get('remind_enabled') === '1', text: get('remind_text') } });
  }

  if (path === '/api/admin/challenges' && m === 'POST') {
    const b = await body(req);
    const name = String(b.name || '').trim();
    if (!name) throw new HttpError(400, 'Напиши название');
    const dir = DIRS.includes(b.dir) ? b.dir : 'train';
    const id = 'c' + Date.now().toString(36);
    const TILE: Record<string, string> = { train: '#F6CDB8', food: '#D7E6CF', care: '#F3D3E0', energy: '#D3DFF2' };
    await DB.prepare('INSERT INTO challenges (id, name, rule, task, days, dir, points, group_url, art, tile, open, sort, created_at) VALUES (?,?,?,?,?,?,10,?,?,?,1,?,?)')
      .bind(id, name.slice(0, 80), String(b.rule || '').slice(0, 300), String(b.task || b.rule || name).slice(0, 120), Number(b.days) || 0, dir,
        String(b.group || ''), 'daily', TILE[dir], now(), now()).run();
    return json({ ok: true, id });
  }

  mt = path.match(/^\/api\/admin\/challenges\/([\w-]+)$/);
  if (mt && m === 'PUT') {
    const b = await body(req);
    await DB.prepare('UPDATE challenges SET open = ? WHERE id = ?').bind(b.open ? 1 : 0, mt[1]).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/remind' && m === 'PUT') {
    const b = await body(req);
    await DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('remind_enabled', ?)").bind(b.on ? '1' : '0').run();
    if (typeof b.text === 'string' && b.text.trim()) await DB.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('remind_text', ?)").bind(b.text.trim().slice(0, 500)).run();
    return json({ ok: true });
  }

  if (path === '/api/admin/chat' && m === 'GET') {
    const today = dayOf(env);
    const start = Date.parse(today + 'T00:00:00Z') - Number(env.TZ_OFFSET_MIN || '180') * 60000;
    const [count, writers, reported, recent, blocked] = await Promise.all([
      num(DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE created_at >= ? AND deleted = 0').bind(start)),
      num(DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM messages WHERE created_at >= ?').bind(start)),
      DB.prepare(
        `SELECT m.id, m.user_id, m.text, m.created_at, u.first_name, u.last_name, COUNT(r.user_id) AS reports
         FROM reports r JOIN messages m ON m.id = r.message_id JOIN users u ON u.id = m.user_id
         WHERE m.deleted = 0 AND m.reviewed = 0 GROUP BY m.id ORDER BY reports DESC`
      ).all<any>(),
      DB.prepare('SELECT m.id, m.user_id, m.text, m.created_at, u.first_name, u.last_name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.deleted = 0 ORDER BY m.id DESC LIMIT 30').all<any>(),
      DB.prepare('SELECT id, first_name, last_name FROM users WHERE blocked = 1').all<any>()
    ]);
    const name = (r: any) => [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Участница';
    return json({
      count, writers,
      reported: reported.results.map((r) => ({ id: r.id, userId: r.user_id, name: name(r), text: r.text, at: r.created_at, reports: r.reports })),
      recent: recent.results.map((r) => ({ id: r.id, userId: r.user_id, name: name(r), text: r.text, at: r.created_at })),
      blocked: blocked.results.map((r) => ({ id: r.id, name: name(r) }))
    });
  }

  mt = path.match(/^\/api\/admin\/chat\/(\d+)\/(delete|keep)$/);
  if (mt && m === 'POST') {
    if (mt[2] === 'delete') await DB.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').bind(Number(mt[1])).run();
    else await DB.prepare('UPDATE messages SET reviewed = 1 WHERE id = ?').bind(Number(mt[1])).run();
    return json({ ok: true });
  }

  mt = path.match(/^\/api\/admin\/users\/(\d+)\/(block|unblock)$/);
  if (mt && m === 'POST') {
    const block = mt[2] === 'block';
    await DB.prepare('UPDATE users SET blocked = ? WHERE id = ?').bind(block ? 1 : 0, Number(mt[1])).run();
    if (block) await DB.prepare('UPDATE messages SET deleted = 1 WHERE user_id = ? AND id IN (SELECT message_id FROM reports)').bind(Number(mt[1])).run();
    return json({ ok: true });
  }

  return null;
}
