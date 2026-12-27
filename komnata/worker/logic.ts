/** Rules of the game: days, circles, rewards and levels. No imports, so the tests can load it alone. */

/** Calendar day (YYYY-MM-DD) for someone whose clock is tzMin minutes east of UTC. */
export function dayFor(tzMin: number, ms = Date.now()): string {
  return new Date(ms + tzMin * 60000).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Terms a person can choose. 0 means «Без срока»: days are counted, nothing breaks, no reward. */
export const PERIODS = [7, 10, 14, 21, 0];

/** What a circle without gaps gives. */
export const REWARDS: Record<number, { name: string; what: string }> = {
  7: { name: 'Свеча', what: 'Аудио-послание от Анастасии' },
  10: { name: 'Лампа', what: 'Бонусная медитация, которой нет в комнатах' },
  14: { name: 'Ключ', what: 'Ключ к тайной 12-й комнате' },
  21: { name: 'Рассвет', what: 'Вопрос Анастасии вне очереди и ключ' }
};

/** Levels grow with the number of days a person practised (any meditation, listened to the end). */
export const LEVELS = [
  { name: 'Семя', at: 0 },
  { name: 'Росток', at: 5 },
  { name: 'Бутон', at: 15 },
  { name: 'Лотос', at: 30 },
  { name: 'Сияние', at: 60 }
];

export function levelOf(days: number): number {
  let i = 0;
  LEVELS.forEach((l, k) => { if (days >= l.at) i = k; });
  return i;
}

export interface CircleRow {
  id: number;
  period: number;
  start_day: string;
  done: number;
  last_day: string;
  status: string;
}

/** An active circle with a term breaks when a whole day passed without the practice. */
export function isBroken(c: CircleRow, today: string): boolean {
  if (c.status !== 'active' || !c.period) return false;
  const last = c.last_day || addDays(c.start_day, -1);
  return last < addDays(today, -1);
}

/** The day the circle broke on: the first day without the practice. */
export function brokenOn(c: CircleRow): string {
  return addDays(c.last_day || addDays(c.start_day, -1), 1);
}

/** Count today's practice in the circle. Returns what changed, or null if today was already counted. */
export function markCircle(c: CircleRow, today: string): { done: number; finished: boolean } | null {
  if (c.status !== 'active' || c.last_day === today) return null;
  const done = c.done + 1;
  return { done, finished: c.period > 0 && done >= c.period };
}

/** Which day of the circle today is (1-based). */
export function dayNumber(c: CircleRow, today: string): number {
  const a = new Date(c.start_day + 'T00:00:00Z').getTime();
  const b = new Date(today + 'T00:00:00Z').getTime();
  return Math.round((b - a) / 86400000) + 1;
}
