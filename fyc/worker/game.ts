import { addDays, dayOf, DIRS, SKILL_SIZE, STONES, type Dir, type Env } from './env';

export const DIR_LABEL: Record<Dir, string> = {
  train: 'Тренировки',
  food: 'Питание',
  care: 'Массаж, спа, уход',
  energy: 'Энергия'
};

export function stoneFor(total: number) {
  let i = 0;
  STONES.forEach((s, k) => {
    if (total >= s.at) i = k;
  });
  const cur = STONES[i];
  const next = STONES[i + 1] || null;
  return { index: i, stone: cur, next, into: total - cur.at, span: next ? next.at - cur.at : 1 };
}

/** Days in a row with at least one point, counting back from today (or yesterday, if today is still empty). */
export function streakFrom(days: Set<string>, today: string): number {
  let d = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export async function pointsByDir(env: Env, userId: number): Promise<Record<Dir, number>> {
  const rows = await env.DB.prepare('SELECT dir, SUM(points) AS p FROM logs WHERE user_id = ? GROUP BY dir').bind(userId).all<{ dir: Dir; p: number }>();
  const out = { train: 0, food: 0, care: 0, energy: 0 } as Record<Dir, number>;
  for (const r of rows.results) if (r.dir in out) out[r.dir] = r.p || 0;
  return out;
}

export async function activeDays(env: Env, userId: number, since: string): Promise<Set<string>> {
  const rows = await env.DB.prepare('SELECT DISTINCT day FROM logs WHERE user_id = ? AND day >= ?').bind(userId, since).all<{ day: string }>();
  return new Set(rows.results.map((r) => r.day));
}

const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** Everything the home and challenge screens need for one person. */
export async function profile(env: Env, userId: number) {
  const today = dayOf(env);
  const [points, days, todayRows, chRows, memRows, chLogs, savedRows, userRow] = await Promise.all([
    pointsByDir(env, userId),
    activeDays(env, userId, addDays(today, -400)),
    env.DB.prepare("SELECT dir, source, ref FROM logs WHERE user_id = ? AND day = ?").bind(userId, today).all<{ dir: Dir; source: string; ref: string }>(),
    env.DB.prepare('SELECT * FROM challenges ORDER BY sort, created_at').all<any>(),
    env.DB.prepare('SELECT challenge_id, joined_at FROM memberships WHERE user_id = ?').bind(userId).all<{ challenge_id: string; joined_at: number }>(),
    env.DB.prepare("SELECT ref, COUNT(DISTINCT day) AS n FROM logs WHERE user_id = ? AND source = 'challenge' GROUP BY ref").bind(userId).all<{ ref: string; n: number }>(),
    env.DB.prepare('SELECT material_id FROM saved WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all<{ material_id: number }>(),
    env.DB.prepare('SELECT remind FROM users WHERE id = ?').bind(userId).first<{ remind: number }>()
  ]);
  const total = DIRS.reduce((a, d) => a + points[d], 0);
  const st = stoneFor(total);
  const todayCounts = { train: 0, food: 0, care: 0, energy: 0 } as Record<Dir, number>;
  const checkedToday = new Set<string>();
  for (const r of todayRows.results) {
    if (r.source === 'action' && r.dir in todayCounts) todayCounts[r.dir]++;
    if (r.source === 'challenge') checkedToday.add(r.ref);
  }
  // Monday of this week
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monday = addDays(today, -dow);
  const week = WEEK.map((label, i) => {
    const d = addDays(monday, i);
    return { label, state: d === today ? (days.has(d) ? 'done' : 'today') : d > today ? 'future' : days.has(d) ? 'done' : 'missed' };
  });
  const joined = new Map(memRows.results.map((m) => [m.challenge_id, m.joined_at]));
  const progress = new Map(chLogs.results.map((r) => [r.ref, r.n]));
  const challenges = chRows.results
    .filter((c) => c.open || joined.has(c.id))
    .map((c) => ({
      id: c.id, name: c.name, rule: c.rule, task: c.task, days: c.days, dir: c.dir, dirLabel: DIR_LABEL[c.dir as Dir] || '',
      points: c.points, group: c.group_url, art: c.art, tile: c.tile, open: !!c.open,
      joined: joined.has(c.id), progress: progress.get(c.id) || 0, doneToday: checkedToday.has(c.id)
    }));
  return {
    points,
    total,
    stone: { id: st.stone.id, name: st.stone.name, index: st.index },
    next: st.next ? { id: st.next.id, name: st.next.name, gen: st.next.gen, at: st.next.at } : null,
    into: st.into,
    span: st.span,
    stones: STONES,
    skills: DIRS.map((d) => ({ dir: d, label: DIR_LABEL[d], lvl: Math.floor(points[d] / SKILL_SIZE) + 1, pct: points[d] % SKILL_SIZE })),
    streak: streakFrom(days, today),
    week,
    todayCounts,
    actionsToday: todayRows.results.length,
    challenges,
    saved: savedRows.results.map((r) => r.material_id),
    remind: userRow ? !!userRow.remind : true
  };
}
