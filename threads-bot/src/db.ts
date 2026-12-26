/**
 * The queue lives in D1 rather than KV on purpose: KV may answer from a stale
 * copy for up to a minute, and "she pressed «Не публиковать» at 18:59" must be
 * seen by the 19:00 run, wherever in the world that run happens.
 */

/**
 * One row per voice message in the channel, keyed by the message's own number.
 *
 *   new        found, not turned into a post yet
 *   queued     a ready post waiting for its day
 *   publishing part of the chain is out, the rest goes out on the next run
 *   published  out in Threads
 *   skipped    no finished thought in it (or too short, or deleted)
 *   rejected   she pressed «Не публиковать»
 *   failed     broke three times in a row; the error is kept
 */
export type Status = 'new' | 'queued' | 'publishing' | 'published' | 'skipped' | 'rejected' | 'failed';

export interface Post {
  id: number;
  posted_at: string;
  seconds: number;
  caption: string;
  context: string;
  status: Status;
  transcript: string | null;
  /** The transcript stated as one clean, clear thought. */
  thought: string | null;
  reason: string | null;
  title: string | null;
  parts: string[];
  version: number;
  threads_ids: string[];
  permalink: string | null;
  published_at: string | null;
  tries: number;
  error: string | null;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    posted_at TEXT NOT NULL DEFAULT '',
    seconds INTEGER NOT NULL DEFAULT 0,
    caption TEXT NOT NULL DEFAULT '',
    context TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    transcript TEXT,
    reason TEXT,
    title TEXT,
    parts TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 0,
    threads_ids TEXT NOT NULL DEFAULT '[]',
    permalink TEXT,
    published_at TEXT,
    tries INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    updated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS posts_status ON posts (status, id)`,
  `CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT)`,
  // Which Telegram message shows which piece of which post, so that replying
  // to a piece can correct exactly that piece.
  `CREATE TABLE IF NOT EXISTS previews (
    message_id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL,
    part INTEGER NOT NULL,
    version INTEGER NOT NULL
  )`,
];

const ready = new WeakSet<D1Database>();

/** Columns added after the first launch; adding one that exists fails, which is fine. */
const ADDED_COLUMNS = ['ALTER TABLE posts ADD COLUMN thought TEXT'];

export async function ensureSchema(db: D1Database): Promise<void> {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  for (const sql of ADDED_COLUMNS) {
    try {
      await db.prepare(sql).run();
    } catch {
      /* already there */
    }
  }
  ready.add(db);
}

type Row = Record<string, unknown>;

function toPost(row: Row): Post {
  const list = (v: unknown) => {
    try {
      const parsed = JSON.parse(String(v ?? '[]'));
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };
  return {
    id: Number(row.id),
    posted_at: String(row.posted_at ?? ''),
    seconds: Number(row.seconds ?? 0),
    caption: String(row.caption ?? ''),
    context: String(row.context ?? ''),
    status: String(row.status) as Status,
    transcript: (row.transcript as string | null) ?? null,
    thought: (row.thought as string | null) ?? null,
    reason: (row.reason as string | null) ?? null,
    title: (row.title as string | null) ?? null,
    parts: list(row.parts),
    version: Number(row.version ?? 0),
    threads_ids: list(row.threads_ids),
    permalink: (row.permalink as string | null) ?? null,
    published_at: (row.published_at as string | null) ?? null,
    tries: Number(row.tries ?? 0),
    error: (row.error as string | null) ?? null,
  };
}

export async function getPost(db: D1Database, id: number): Promise<Post | null> {
  const row = await db.prepare('SELECT * FROM posts WHERE id = ?').bind(id).first<Row>();
  return row ? toPost(row) : null;
}

export async function listPosts(db: D1Database, status?: Status): Promise<Post[]> {
  const stmt = status
    ? db.prepare('SELECT * FROM posts WHERE status = ? ORDER BY id').bind(status)
    : db.prepare('SELECT * FROM posts ORDER BY id');
  const { results } = await stmt.all<Row>();
  return results.map(toPost);
}

/** The oldest voice message not yet turned into a post, failures included. */
export async function pendingWork(db: D1Database, limit: number): Promise<Post[]> {
  const { results } = await db
    .prepare(`SELECT * FROM posts WHERE status = 'new' ORDER BY id LIMIT ?`)
    .bind(limit)
    .all<Row>();
  return results.map(toPost);
}

/**
 * Posts written under older style rules and not yet out, to be written again
 * from their transcripts: ready ones and skipped ones alike, since a thought
 * that was lost in messy speech may come out once it is stated cleanly. The
 * post she is about to see goes first. Published and rejected ones stay as
 * they are.
 */
export async function reworkCandidates(db: D1Database, styleVersion: number, limit: number, firstId: number): Promise<Post[]> {
  const { results } = await db
    .prepare(
      `SELECT p.* FROM posts p LEFT JOIN state s ON s.key = 'style:' || p.id
       WHERE p.status IN ('queued', 'skipped') AND p.transcript IS NOT NULL AND length(p.transcript) >= 80
         AND COALESCE(CAST(s.value AS INTEGER), 0) < ?
       ORDER BY (p.id = ?) DESC, p.id LIMIT ?`,
    )
    .bind(styleVersion, firstId, limit)
    .all<Row>();
  return results.map(toPost);
}

/** The oldest ready post: the queue runs in the channel's own order. */
export async function nextQueued(db: D1Database): Promise<Post | null> {
  const row = await db.prepare(`SELECT * FROM posts WHERE status = 'queued' ORDER BY id LIMIT 1`).first<Row>();
  return row ? toPost(row) : null;
}

export async function counts(db: D1Database): Promise<Record<Status, number>> {
  const { results } = await db.prepare('SELECT status, COUNT(*) AS n FROM posts GROUP BY status').all<Row>();
  const out = { new: 0, queued: 0, publishing: 0, published: 0, skipped: 0, rejected: 0, failed: 0 } as Record<Status, number>;
  for (const r of results) out[String(r.status) as Status] = Number(r.n);
  return out;
}

export async function insertFound(
  db: D1Database,
  rows: { id: number; posted_at: string; seconds: number; caption: string; context: string; status: Status; reason?: string }[],
): Promise<void> {
  if (!rows.length) return;
  const now = new Date().toISOString();
  await db.batch(
    rows.map((r) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO posts (id, posted_at, seconds, caption, context, status, reason, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(r.id, r.posted_at, r.seconds, r.caption, r.context, r.status, r.reason ?? null, now),
    ),
  );
}

type Patch = Partial<Omit<Post, 'id'>>;

export async function updatePost(db: D1Database, id: number, patch: Patch): Promise<void> {
  const keys = Object.keys(patch) as (keyof Patch)[];
  if (!keys.length) return;
  const values = keys.map((k) => {
    const v = patch[k];
    return Array.isArray(v) ? JSON.stringify(v) : (v ?? null);
  });
  await db
    .prepare(`UPDATE posts SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
    .bind(...values, new Date().toISOString(), id)
    .run();
}

// ---- state: a handful of named values ----

/** New texts for many posts in one go; each version goes up, so old previews stop working. */
export async function setParts(db: D1Database, list: { id: number; parts: string[]; version: number }[]): Promise<void> {
  if (!list.length) return;
  await db.batch(list.map((p) => db.prepare('UPDATE posts SET parts = ?, version = ? WHERE id = ?').bind(JSON.stringify(p.parts), p.version, p.id)));
}

export async function getState(db: D1Database, key: string): Promise<string | null> {
  const row = await db.prepare('SELECT value FROM state WHERE key = ?').bind(key).first<Row>();
  return row ? ((row.value as string | null) ?? null) : null;
}

export async function setState(db: D1Database, key: string, value: string | number | null): Promise<void> {
  if (value === null) {
    await db.prepare('DELETE FROM state WHERE key = ?').bind(key).run();
    return;
  }
  await db
    .prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value))
    .run();
}

/**
 * Keeps two runs from working at once: a slow run could otherwise still be
 * publishing when the next one starts, and publish the same post twice.
 * Atomic in D1 — the UPDATE only matches while the previous lock has expired.
 */
export async function acquireLock(db: D1Database, now: number, holdMs: number): Promise<boolean> {
  await db.prepare(`INSERT OR IGNORE INTO state (key, value) VALUES ('lock', '0')`).run();
  const res = await db
    .prepare(`UPDATE state SET value = ? WHERE key = 'lock' AND CAST(value AS INTEGER) < ?`)
    .bind(String(now + holdMs), now)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function releaseLock(db: D1Database): Promise<void> {
  await setState(db, 'lock', '0');
}

// ---- previews: Telegram message -> piece of a post ----

export async function rememberPreview(db: D1Database, messageId: number, postId: number, part: number, version: number) {
  await db
    .prepare('INSERT OR REPLACE INTO previews (message_id, post_id, part, version) VALUES (?, ?, ?, ?)')
    .bind(messageId, postId, part, version)
    .run();
}

export async function findPreview(db: D1Database, messageId: number) {
  const row = await db.prepare('SELECT * FROM previews WHERE message_id = ?').bind(messageId).first<Row>();
  return row ? { postId: Number(row.post_id), part: Number(row.part), version: Number(row.version) } : null;
}
