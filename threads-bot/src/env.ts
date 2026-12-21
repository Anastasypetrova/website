/**
 * Settings. Five values are secret; everything else has a default here, so a
 * first setup is secrets only and nothing else has to be typed in.
 */
export interface Env {
  DB: D1Database;

  OPENAI_API_KEY: string;
  TELEGRAM_BOT_TOKEN: string;
  /** Anastasia's own Telegram id. Until it is set nothing is ever published. */
  OWNER_CHAT_ID?: string;
  THREADS_TOKEN: string;
  /** Lets a short-lived Threads token be swapped for a 60-day one. Optional. */
  THREADS_APP_SECRET?: string;

  CHANNEL?: string;
  PUBLISH_TIME?: string;
  TIMEZONE?: string;
  TRANSCRIBE_MODEL?: string;
  WRITER_MODEL?: string;
  /** Voice messages turned into posts per run (one run every 15 minutes). */
  BATCH?: string;
  /** Shorter voice messages are skipped without being transcribed. */
  MIN_SECONDS?: string;
  /** Forwarded voice messages are used only from these, comma-separated. */
  OWN_SOURCES?: string;
  THREADS_API?: string;
  OPENAI_API?: string;
}

export const VERSION = '2026-12-21.3';

const DEFAULTS = {
  CHANNEL: 'into_samadhi',
  PUBLISH_TIME: '19:00',
  TIMEZONE: 'Europe/Moscow',
  TRANSCRIBE_MODEL: 'gpt-4o-transcribe',
  WRITER_MODEL: 'gpt-4.1',
  BATCH: '4',
  MIN_SECONDS: '25',
  OWN_SOURCES: 'Samadhi Club, Anastasia Petrova, Энергия и состояние, Чат💬 Энергия и Состояние',
  THREADS_API: 'https://graph.threads.net',
  OPENAI_API: 'https://api.openai.com/v1',
};

export interface Config {
  openaiKey: string;
  botToken: string;
  ownerChatId: string;
  threadsToken: string;
  threadsAppSecret: string;
  channel: string;
  publishMinutes: number;
  publishTime: string;
  timezone: string;
  transcribeModel: string;
  writerModel: string;
  batch: number;
  minSeconds: number;
  ownSources: string[];
  threadsApi: string;
  openaiApi: string;
}

/**
 * Secrets are trimmed: pasting one into a dashboard field very easily picks up
 * a trailing newline or space, and the service then rejects a key that looks
 * right on screen.
 */
export function config(env: Env): Config {
  const clean = (value: string | undefined) => (value ?? '').trim();
  const pick = (key: keyof typeof DEFAULTS) => clean(env[key]) || DEFAULTS[key];
  const publishTime = /^\d{1,2}:\d{2}$/.test(pick('PUBLISH_TIME')) ? pick('PUBLISH_TIME') : DEFAULTS.PUBLISH_TIME;
  const [h, m] = publishTime.split(':').map(Number);
  const num = (key: 'BATCH' | 'MIN_SECONDS') => {
    const n = Number(pick(key));
    return Number.isFinite(n) && n >= 0 ? n : Number(DEFAULTS[key]);
  };
  return {
    openaiKey: clean(env.OPENAI_API_KEY),
    botToken: clean(env.TELEGRAM_BOT_TOKEN),
    ownerChatId: clean(env.OWNER_CHAT_ID),
    threadsToken: clean(env.THREADS_TOKEN),
    threadsAppSecret: clean(env.THREADS_APP_SECRET),
    channel: pick('CHANNEL').replace(/^@/, ''),
    publishMinutes: h * 60 + m,
    publishTime,
    timezone: pick('TIMEZONE'),
    transcribeModel: pick('TRANSCRIBE_MODEL'),
    writerModel: pick('WRITER_MODEL'),
    batch: Math.max(1, Math.min(8, num('BATCH'))),
    minSeconds: num('MIN_SECONDS'),
    ownSources: pick('OWN_SOURCES').split(',').map((x) => x.trim()).filter(Boolean),
    threadsApi: pick('THREADS_API').replace(/\/+$/, ''),
    openaiApi: pick('OPENAI_API').replace(/\/+$/, ''),
  };
}

/**
 * Keys that never have to be typed anywhere: both are derived from the bot
 * token, so they change if the bot token does and are unguessable without it.
 * One proves a webhook call really comes from Telegram, the other opens the
 * page with every post on it.
 */
export async function derivedKey(cfg: Config, purpose: 'webhook' | 'bank'): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(cfg.botToken), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('samadhi-threads:' + purpose)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fingerprint(value: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
