/**
 * Publishing to Threads through Meta's official Threads API.
 *
 * A post is two calls: create a container with the text, then publish it.
 * A chain is the same thing repeated, each piece a reply to the piece before
 * it. Every published piece is saved straight away, so a chain broken halfway
 * is finished on the next run rather than started again from the top.
 *
 * The token lives 60 days and is refreshed by the bot itself once a week; the
 * fresh one is kept in the database, since a Worker cannot rewrite its own
 * secrets. Pasting a new THREADS_TOKEN into Cloudflare always wins over the
 * stored one.
 */
import type { Config } from './env';
import { fingerprint } from './env';
import { getState, setState } from './db';

export class ThreadsError extends Error {}

type Json = Record<string, unknown>;

/**
 * Meta's short messages ("API access blocked") mean different things in
 * different places, so an error says which step failed and carries Meta's own
 * code, subcode, explanation and trace id: together they identify the cause,
 * and Meta's support asks for the trace id.
 */
async function call(url: string, init?: RequestInit, step = ''): Promise<Json> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: Json = {};
  try {
    data = JSON.parse(text);
  } catch {
    /* keep the raw text for the error below */
  }
  if (!res.ok || data.error) {
    const err = (data.error as Json | undefined) ?? {};
    const message = String(err.message ?? text.slice(0, 300));
    const human = [err.error_user_title, err.error_user_msg].filter(Boolean).join(': ');
    const meta = [
      err.code != null && `code ${err.code}`,
      err.error_subcode != null && `subcode ${err.error_subcode}`,
      err.type && `type ${err.type}`,
      err.fbtrace_id && `fbtrace_id ${err.fbtrace_id}`,
    ].filter(Boolean).join(', ');
    throw new ThreadsError(
      `Threads ${res.status}${step ? ` (${step})` : ''}: ${message}${human ? ` — ${human}` : ''}${meta ? ` [${meta}]` : ''}`,
    );
  }
  return data;
}

const form = (fields: Record<string, string>) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

// ---- token ----

const DAY_MS = 24 * 3600 * 1000;
const REFRESH_EVERY_MS = 7 * DAY_MS;

export async function currentToken(db: D1Database, cfg: Config): Promise<string> {
  const source = await getState(db, 'threads_token_source');
  const stored = await getState(db, 'threads_token');
  if (stored && source === (await fingerprint(cfg.threadsToken))) return stored;
  return cfg.threadsToken;
}

async function store(db: D1Database, token: string, expiresIn: unknown, now: Date) {
  const secs = Number(expiresIn);
  await setState(db, 'threads_token', token);
  await setState(db, 'threads_token_refreshed', now.toISOString());
  await setState(db, 'threads_token_expires', Number.isFinite(secs) && secs > 0 ? new Date(now.getTime() + secs * 1000).toISOString() : null);
  await setState(db, 'threads_token_error', null);
}

/**
 * Keeps the token alive, and returns what went wrong if it could not.
 *
 * A token pasted into Cloudflare is adopted as soon as it is seen. The first
 * time, it is swapped for a 60-day one if the app secret is known (a token
 * that already is one makes that call fail, which is fine); after that it is
 * refreshed weekly. Meta refuses to refresh a token younger than a day, so a
 * failure is retried twice a day and only worth a message when the token is
 * close to running out.
 */
export async function keepTokenAlive(db: D1Database, cfg: Config, now: Date): Promise<string | null> {
  if (!cfg.threadsToken) return null;
  const fp = await fingerprint(cfg.threadsToken);
  if ((await getState(db, 'threads_token_source')) !== fp) {
    await setState(db, 'threads_token', cfg.threadsToken);
    await setState(db, 'threads_token_source', fp);
    await setState(db, 'threads_token_adopted', now.toISOString());
    for (const k of ['threads_token_refreshed', 'threads_token_expires', 'threads_token_tried', 'threads_token_error']) {
      await setState(db, k, null);
    }
  }
  const refreshed = await getState(db, 'threads_token_refreshed');
  if (refreshed && now.getTime() - Date.parse(refreshed) < REFRESH_EVERY_MS) return null;
  const tried = await getState(db, 'threads_token_tried');
  if (tried && now.getTime() - Date.parse(tried) < DAY_MS / 2) return null;
  await setState(db, 'threads_token_tried', now.toISOString());

  const token = (await getState(db, 'threads_token')) ?? cfg.threadsToken;
  if (!refreshed && cfg.threadsAppSecret) {
    try {
      const data = await call(`${cfg.threadsApi}/access_token?` + new URLSearchParams({
        grant_type: 'th_exchange_token',
        client_secret: cfg.threadsAppSecret,
        access_token: token,
      }));
      await store(db, String(data.access_token), data.expires_in, now);
      return null;
    } catch {
      /* already a 60-day token, or a wrong secret: a refresh will tell */
    }
  }
  try {
    const data = await call(`${cfg.threadsApi}/refresh_access_token?` + new URLSearchParams({
      grant_type: 'th_refresh_token',
      access_token: token,
    }));
    await store(db, String(data.access_token), data.expires_in, now);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setState(db, 'threads_token_error', msg);
    return msg;
  }
}

/** True when a failed refresh is worth bothering Anastasia about. */
export async function tokenAtRisk(db: D1Database, now: Date): Promise<boolean> {
  const expires = await getState(db, 'threads_token_expires');
  if (expires) return Date.parse(expires) - now.getTime() < 10 * DAY_MS;
  const adopted = await getState(db, 'threads_token_adopted');
  return !!adopted && now.getTime() - Date.parse(adopted) > 2 * DAY_MS;
}

// ---- publishing ----

export async function me(cfg: Config, token: string): Promise<{ id: string; username: string }> {
  const data = await call(`${cfg.threadsApi}/v1.0/me?` + new URLSearchParams({ fields: 'id,username', access_token: token }), undefined, 'чтение профиля');
  return { id: String(data.id), username: String(data.username ?? '') };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Text containers are usually ready at once; the wait is for the odd slow one. */
async function waitReady(cfg: Config, token: string, container: string, pauseMs: number): Promise<void> {
  for (let i = 0; i < 10; i++) {
    let status = '';
    try {
      const data = await call(`${cfg.threadsApi}/v1.0/${container}?` + new URLSearchParams({ fields: 'status,error_message', access_token: token }));
      status = String(data.status ?? '');
      if (status === 'ERROR' || status === 'EXPIRED') throw new ThreadsError(`Threads не принял текст: ${data.error_message ?? status}`);
    } catch (e) {
      if (e instanceof ThreadsError && /не принял/.test(e.message)) throw e;
    }
    if (status === 'FINISHED' || status === 'PUBLISHED') return;
    await sleep(pauseMs);
  }
}

/**
 * Asks whether this token may publish, without publishing anything: the
 * publishing quota is only readable with the publishing permission.
 */
export async function publishingQuota(cfg: Config, token: string, userId: string): Promise<{ used: number; total: number }> {
  const data = await call(
    `${cfg.threadsApi}/v1.0/${userId}/threads_publishing_limit?` + new URLSearchParams({ fields: 'quota_usage,config', access_token: token }),
    undefined,
    'проверка права публиковать',
  );
  const first = (Array.isArray(data.data) ? data.data[0] : data) as Json;
  const config = (first?.config ?? {}) as Json;
  return { used: Number(first?.quota_usage ?? 0), total: Number(config.quota_total ?? 250) };
}

export interface ChainProgress {
  ids: string[];
  permalink: string | null;
}

/**
 * Publishes the pieces not yet out. `done` are the ids already published from
 * an earlier, interrupted attempt; `onPiece` is called after each new one so
 * the caller can save progress before the next call can fail.
 */
export async function publishChain(
  cfg: Config,
  token: string,
  parts: string[],
  done: string[],
  onPiece: (ids: string[]) => Promise<void>,
  pauseMs = 2000,
): Promise<ChainProgress> {
  const user = await me(cfg, token);
  const ids = [...done];
  for (let i = ids.length; i < parts.length; i++) {
    const fields: Record<string, string> = { media_type: 'TEXT', text: parts[i], access_token: token };
    if (i > 0) fields.reply_to_id = ids[i - 1];
    const container = await call(`${cfg.threadsApi}/v1.0/${user.id}/threads`, form(fields), `создание поста ${i + 1}/${parts.length}`);
    await waitReady(cfg, token, String(container.id), pauseMs);
    const published = await call(
      `${cfg.threadsApi}/v1.0/${user.id}/threads_publish`,
      form({ creation_id: String(container.id), access_token: token }),
      `публикация поста ${i + 1}/${parts.length}`,
    );
    ids.push(String(published.id));
    await onPiece(ids);
  }
  let permalink: string | null = null;
  try {
    const data = await call(`${cfg.threadsApi}/v1.0/${ids[0]}?` + new URLSearchParams({ fields: 'permalink', access_token: token }));
    permalink = data.permalink ? String(data.permalink) : null;
  } catch {
    /* the post is out either way; the link is a nicety */
  }
  if (!permalink && user.username) permalink = `https://www.threads.net/@${user.username}`;
  return { ids, permalink };
}
