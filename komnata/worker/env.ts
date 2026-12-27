export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  CLUB_CHANNEL_ID: string;
  SUBSCRIBE_URL: string;
  ADMIN_IDS: string;
  APP_URL: string;
  /** Local development only (.dev.vars): act as this Telegram user without Telegram. Ignored unless the request comes from localhost. */
  DEV_USER_ID?: string;
}

export const now = () => Date.now();

/** Telegram lets a bot fetch files up to 20 MB: bigger audio cannot play in the app. */
export const MAX_FILE = 20 * 1024 * 1024;

export function adminIds(env: Env): number[] {
  return (env.ADMIN_IDS || '').split(',').map((s) => Number(s.trim())).filter(Boolean);
}

export function isAdmin(env: Env, userId: number): boolean {
  return adminIds(env).includes(userId);
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code = '') {
    super(message);
  }
}

export async function getSetting(env: Env, key: string): Promise<string> {
  return (await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? '';
}

export async function setSetting(env: Env, key: string, value: string) {
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value).run();
}

export function formatDuration(sec: number): string {
  if (!sec) return '';
  const m = Math.round(sec / 60);
  return m >= 1 ? `${m} мин` : `${sec} с`;
}
