export interface Env {
  DB: D1Database;
  /** Missing until R2 is turned on (see wrangler.toml). */
  AUDIO?: R2Bucket;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  CHANNEL_ID: string;
  CHANNEL_LINK: string;
  ADMIN_IDS: string;
  APP_URL: string;
  TZ_OFFSET_MIN: string;
  /** Local development only (.dev.vars): act as this Telegram user without Telegram. Ignored unless the request comes from localhost. */
  DEV_USER_ID?: string;
  /** Secret, set by the owner in Cloudflare: key for food photo recognition. Without it the diary works by hand only. */
  ANTHROPIC_API_KEY?: string;
  /** Optional: model for food recognition (default claude-opus-5-6). */
  FOOD_MODEL?: string;
  /** Optional: recognitions per member per day (default 5). */
  FOOD_DAILY_LIMIT?: string;
}

export const DIRS = ['train', 'food', 'care', 'energy'] as const;
export type Dir = (typeof DIRS)[number];

/** Points for one tick of an action button, and how many ticks per direction count each day. */
export const ACTION_POINTS = 10;
export const ACTION_DAILY_LIMIT = 3;
/** Points for finishing a podcast or practice inside the app (once per material). */
export const LISTEN_POINTS = 0; // listening is not an action: no points (decided 23.12.2026)

/** The stones a member collects: points needed for each. Pictures live in public/art/stones. */
export const STONES = [
  { id: 'quartz', name: 'Кварц', gen: 'Кварца', at: 0 },
  { id: 'jade', name: 'Нефрит', gen: 'Нефрита', at: 50 },
  { id: 'amber', name: 'Янтарь', gen: 'Янтаря', at: 150 },
  { id: 'amethyst', name: 'Аметист', gen: 'Аметиста', at: 300 },
  { id: 'sapphire', name: 'Сапфир', gen: 'Сапфира', at: 600 },
  { id: 'emerald', name: 'Изумруд', gen: 'Изумруда', at: 1000 },
  { id: 'pearl', name: 'Жемчуг', gen: 'Жемчуга', at: 1600 },
  { id: 'diamond', name: 'Бриллиант', gen: 'Бриллианта', at: 2500 }
];

/** Each direction gets its own level every SKILL_SIZE points. */
export const SKILL_SIZE = 100;

export const now = () => Date.now();

/** Calendar day (YYYY-MM-DD) in the club's time zone. */
export function dayOf(env: Env, ms = Date.now()): string {
  const off = Number(env.TZ_OFFSET_MIN || '180') * 60000;
  return new Date(ms + off).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isAdmin(env: Env, userId: number): boolean {
  return (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean).includes(String(userId));
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
