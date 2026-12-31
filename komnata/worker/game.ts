import { MAX_FILE, formatDuration, getSetting, now, type Env } from './env';
import { LEVELS, REWARDS, brokenOn, dayFor, dayNumber, isBroken, levelOf, markCircle, type CircleRow } from './logic';

export interface Circle extends CircleRow {
  user_id: number;
  med_id: string;
}

export interface MedRow {
  id: string; title: string; about: string; author_id: number; kind: string; section: string; body: string; scene: string;
  file_id: string; file_size: number; mime: string; duration: number; hidden: number; sort: number;
  author_name: string | null; author_role: string | null; author_color: string | null;
}

export async function userTz(env: Env, uid: number): Promise<number> {
  return (await env.DB.prepare('SELECT tz_min FROM users WHERE id = ?').bind(uid).first<{ tz_min: number }>())?.tz_min ?? 180;
}

/** Close circles that missed a day. Run before reading or changing a person's circles. */
export async function settle(env: Env, uid: number, today: string): Promise<Circle[]> {
  const rows = (await env.DB.prepare("SELECT * FROM circles WHERE user_id = ? AND status = 'active'").bind(uid).all<Circle>()).results;
  const alive: Circle[] = [];
  for (const c of rows) {
    if (isBroken(c, today)) {
      await env.DB.prepare("UPDATE circles SET status = 'broken', ended_at = ? WHERE id = ?").bind(now(), c.id).run();
    } else alive.push(c);
  }
  return alive;
}

/** What the person has unlocked with rewards. */
export async function unlocks(env: Env, uid: number) {
  const rows = (await env.DB.prepare('SELECT period, COUNT(*) AS n FROM rewards WHERE user_id = ? GROUP BY period').bind(uid).all<{ period: number; n: number }>()).results;
  const has = (p: number) => rows.find((r) => r.period === p)?.n || 0;
  const asked = (await env.DB.prepare('SELECT COUNT(*) AS n FROM questions WHERE user_id = ?').bind(uid).first<{ n: number }>())?.n || 0;
  return {
    candle: has(7) > 0,
    lamp: has(10) > 0,
    key: has(14) > 0 || has(21) > 0,
    dawn: has(21) > 0,
    questionsLeft: Math.max(0, has(21) - asked)
  };
}

export type Unlocks = Awaited<ReturnType<typeof unlocks>>;

export function canOpen(kind: string, u: Unlocks, admin: boolean) {
  if (admin) return true;
  if (kind === 'secret') return u.key;
  if (kind === 'bonus') return u.lamp;
  return true;
}

export const hasAudio = (m: { file_id: string; file_size: number }) => !!m.file_id && m.file_size <= MAX_FILE;
/** Something to practise with: audio that can play, or a text. */
export const playable = (m: { file_id: string; file_size: number; body?: string }) => hasAudio(m) || !!(m.body || '').trim();

export async function practiceDays(env: Env, uid: number): Promise<number> {
  return (await env.DB.prepare('SELECT COUNT(DISTINCT day) AS n FROM marks WHERE user_id = ?').bind(uid).first<{ n: number }>())?.n || 0;
}

export function levelInfo(days: number) {
  const i = levelOf(days);
  const cur = LEVELS[i], next = LEVELS[i + 1] || null;
  return { index: i, name: cur.name, days, next: next ? { name: next.name, at: next.at } : null, from: cur.at, levels: LEVELS };
}

export async function loadMeds(env: Env, withHidden = false): Promise<MedRow[]> {
  return (await env.DB.prepare(
    `SELECT m.*, a.name AS author_name, a.role AS author_role, a.color AS author_color
       FROM meditations m LEFT JOIN authors a ON a.id = m.author_id
      ${withHidden ? '' : 'WHERE m.hidden = 0'} ORDER BY COALESCE(a.sort, 0), m.sort, m.created_at`
  ).all<MedRow>()).results;
}

export function medView(m: MedRow, u: Unlocks, admin: boolean, people: Record<string, number>, today: Record<string, number>) {
  return {
    id: m.id, title: m.title, about: m.about, kind: m.kind, section: m.section, scene: m.scene,
    author: m.author_id && m.author_name ? { id: m.author_id, name: m.author_name, role: m.author_role || '', color: m.author_color || '#6F8FB8' } : null,
    dur: formatDuration(m.duration), audio: hasAudio(m), text: !!m.body.trim(), playable: playable(m), open: canOpen(m.kind, u, admin),
    people: people[m.id] || 0, today: today[m.id] || 0
  };
}

/** Everything the app shows about one person. */
export async function personState(env: Env, uid: number, admin: boolean) {
  const tz = await userTz(env, uid);
  const today = dayFor(tz);
  await settle(env, uid, today);
  const [meds, u, days, circleRows, rewardRows, markRows, peopleRows, todayRows, me, candleFile] = await Promise.all([
    loadMeds(env),
    unlocks(env, uid),
    practiceDays(env, uid),
    env.DB.prepare(
      `SELECT * FROM circles WHERE user_id = ? AND (status = 'active' OR id IN (SELECT MAX(id) FROM circles WHERE user_id = ? GROUP BY med_id)) ORDER BY id DESC`
    ).bind(uid, uid).all<Circle>(),
    env.DB.prepare('SELECT * FROM rewards WHERE user_id = ? ORDER BY created_at DESC').bind(uid).all<{ circle_id: number; med_id: string; period: number; created_at: number }>(),
    env.DB.prepare('SELECT med_id FROM marks WHERE user_id = ? AND day = ?').bind(uid, today).all<{ med_id: string }>(),
    env.DB.prepare("SELECT med_id, COUNT(*) AS n FROM circles WHERE status = 'active' GROUP BY med_id").all<{ med_id: string; n: number }>(),
    env.DB.prepare('SELECT med_id, COUNT(*) AS n FROM marks WHERE day = ? GROUP BY med_id').bind(today).all<{ med_id: string; n: number }>(),
    env.DB.prepare('SELECT remind_time, remind FROM users WHERE id = ?').bind(uid).first<{ remind_time: string; remind: string }>(),
    getSetting(env, 'reward7_file')
  ]);
  const people = Object.fromEntries(peopleRows.results.map((r) => [r.med_id, r.n]));
  const todayN = Object.fromEntries(todayRows.results.map((r) => [r.med_id, r.n]));
  const marked = new Set(markRows.results.map((r) => r.med_id));
  const bonus = meds.find((m) => m.kind === 'bonus');
  const secret = meds.find((m) => m.kind === 'secret');
  return {
    today,
    meds: meds.map((m) => medView(m, u, admin, people, todayN)),
    circles: circleRows.results.map((c) => circleView(c, today, marked.has(c.med_id))),
    markedToday: [...marked],
    rewards: rewardRows.results.map((r) => ({ period: r.period, med: r.med_id, at: r.created_at, ...REWARDS[r.period] })),
    unlocks: u,
    extras: {
      candle: !!candleFile,
      bonus: bonus ? { id: bonus.id, ready: playable(bonus) } : null,
      secret: secret ? { id: secret.id, ready: playable(secret) } : null
    },
    level: levelInfo(days),
    remind: { time: me?.remind_time || '', mode: me?.remind || 'on' }
  };
}

export function circleView(c: Circle, today: string, markedToday: boolean) {
  return {
    id: c.id, med: c.med_id, period: c.period, done: c.done, status: c.status, start: c.start_day,
    day: c.status === 'active' ? dayNumber(c, today) : 0,
    markedToday: c.status === 'active' && c.last_day === today,
    listenedToday: markedToday,
    brokenOn: c.status === 'broken' ? dayNumber(c, brokenOn(c)) : 0,
    reward: c.period ? REWARDS[c.period]?.name || '' : ''
  };
}

const MILESTONE_AT = [3, 7, 14, 21];

/** A meditation was listened to the end: count the day, move the circle on, give the reward. */
export async function listen(env: Env, uid: number, medId: string) {
  const tz = await userTz(env, uid);
  const today = dayFor(tz);
  const alive = await settle(env, uid, today);
  const daysBefore = await practiceDays(env, uid);
  const c = alive.find((x) => x.med_id === medId) || null;
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO marks (user_id, med_id, day, circle_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(uid, medId, today, c?.id || 0, now()).run();
  const counted = (ins.meta.changes || 0) > 0;
  let milestone = 0, reward = 0, done = c?.done || 0, finished = false;
  if (c) {
    const step = markCircle(c, today);
    if (step) {
      done = step.done;
      finished = step.finished;
      await env.DB.prepare(`UPDATE circles SET done = ?, last_day = ?, status = ?, ended_at = ? WHERE id = ?`)
        .bind(done, today, finished ? 'done' : 'active', finished ? now() : 0, c.id).run();
      if (MILESTONE_AT.includes(done)) milestone = done;
      if (finished && REWARDS[c.period]) {
        await env.DB.prepare('INSERT OR IGNORE INTO rewards (circle_id, user_id, med_id, period, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(c.id, uid, medId, c.period, now()).run();
        reward = c.period;
      }
    }
  }
  const daysAfter = counted ? await practiceDays(env, uid) : daysBefore;
  return {
    counted,
    circle: c ? { id: c.id, period: c.period, done, finished } : null,
    milestone,
    reward,
    level: { before: levelOf(daysBefore), after: levelOf(daysAfter), days: daysAfter }
  };
}
