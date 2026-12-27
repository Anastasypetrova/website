import type { Env } from './env';

/** Call a Bot API method. Throws with Telegram's description when ok is false. */
export async function tg<T = any>(env: Env, method: string, body: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = (await res.json()) as { ok: boolean; result: T; description?: string };
  if (!data.ok) throw new Error(`${method}: ${data.description || res.status}`);
  return data.result;
}

const enc = new TextEncoder();

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export interface TgUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

/**
 * Check the initData string Telegram gives a Mini App.
 * See https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * Returns the user, or null when the signature is wrong or older than a day.
 */
export async function verifyInitData(env: Env, initData: string): Promise<TgUser | null> {
  if (!initData || !env.BOT_TOKEN) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = await hmac(enc.encode('WebAppData'), env.BOT_TOKEN);
  const sig = hex(await hmac(secret, check));
  if (sig !== hash) return null;
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;
  try {
    return JSON.parse(params.get('user') || 'null');
  } catch {
    return null;
  }
}

/** Short signed token so an <audio> tag, which cannot send headers, may fetch media. */
export async function signMediaToken(env: Env, userId: number, ttlSec = 6 * 3600): Promise<string> {
  const payload = `${userId}.${Math.floor(Date.now() / 1000) + ttlSec}`;
  return payload + '.' + hex(await hmac(enc.encode(env.BOT_TOKEN + ':media'), payload)).slice(0, 32);
}

export async function checkMediaToken(env: Env, token: string): Promise<number | null> {
  const [uid, exp, sig] = (token || '').split('.');
  if (!uid || !exp || !sig) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  const good = hex(await hmac(enc.encode(env.BOT_TOKEN + ':media'), `${uid}.${exp}`)).slice(0, 32);
  return good === sig ? Number(uid) : null;
}

/** True when the person is in the closed channel of Samadhi Club right now. */
export async function isClubMember(env: Env, userId: number): Promise<boolean> {
  const m = await tg<{ status: string; is_member?: boolean }>(env, 'getChatMember', { chat_id: env.CLUB_CHANNEL_ID, user_id: userId });
  return ['creator', 'administrator', 'member', 'owner'].includes(m.status) || (m.status === 'restricted' && !!m.is_member);
}
