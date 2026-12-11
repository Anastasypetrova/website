/**
 * Publication days are counted on Anastasia's clock, not UTC: "today at 19:00"
 * means 19:00 in her time zone.
 */
export interface Local {
  /** YYYY-MM-DD in the configured time zone. */
  day: string;
  /** Minutes since local midnight. */
  minutes: number;
}

export function local(date: Date, timezone: string): Local {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** How much warning a post gets before it goes out, at the least. */
export const NOTICE_MINUTES = 120;

/**
 * The day a post shown to her right now will go out: today, if today's slot
 * is still free and still at least NOTICE_MINUTES away, otherwise tomorrow.
 */
export function slotDay(now: Date, timezone: string, publishMinutes: number, lastPublishedDay: string | null): string {
  const t = local(now, timezone);
  const todayFree = lastPublishedDay !== t.day && t.minutes + NOTICE_MINUTES <= publishMinutes;
  return todayFree ? t.day : addDays(t.day, 1);
}

/** "сегодня", "завтра" or "15 декабря" — as the preview message says it. */
export function humanDay(day: string, now: Date, timezone: string): string {
  const today = local(now, timezone).day;
  if (day === today) return 'сегодня';
  if (day === addDays(today, 1)) return 'завтра';
  return ruDate(day);
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

/** "12 января 2025" — written out by hand so it does not depend on ICU data. */
export function ruDate(day: string, withYear = false): string {
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ' ' + y : ''}`;
}
