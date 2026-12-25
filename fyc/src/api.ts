import { initData } from './tg';

export type Dir = 'train' | 'food' | 'care' | 'energy';

export interface Stone { id: string; name: string; gen: string; at: number }
export interface Challenge {
  id: string; name: string; rule: string; task: string; days: number; dir: Dir; dirLabel: string; points: number;
  group: string; art: string; tile: string; open: boolean; joined: boolean; progress: number; doneToday: boolean;
}
export interface Me {
  points: Record<Dir, number>; total: number;
  stone: { id: string; name: string; index: number }; next: { id: string; name: string; gen: string; at: number } | null;
  into: number; span: number; stones: Stone[];
  skills: { dir: Dir; label: string; lvl: number; pct: number }[];
  streak: number; week: { label: string; state: 'done' | 'missed' | 'today' | 'future' }[];
  todayCounts: Record<Dir, number>; actionsToday: number; challenges: Challenge[]; saved: number[]; remind: boolean;
}
export interface Group { name: string; desc: string; url: string; art: string; tile: string }
export interface Session {
  user: { id: number; firstName: string; photo: string }; admin: boolean; mediaToken: string; channelLink: string; chat: { link: string; base: string }; groups: Group[]; me: Me;
}
export interface Material {
  id: number; title: string; text: string; sec: string; kind: string; tags: string[]; dur: string; pinned: boolean; url: string; playable: boolean; youtube: string;
}
export interface Entity { type: string; offset: number; length: number; url?: string; user?: { id: number } }
export interface ChatMsg {
  id: number; uid: number; mine: boolean; author: string; isAuthor: boolean; text: string; kind: string; file: boolean; dur: number; at: number;
  hidden: boolean; avatar: boolean; replyTo: number; replyName: string; replyText: string; entities: Entity[]; extra: Record<string, any>;
  album: string; fwd: string; edited: boolean; reacts: { e: string; n: number; mine: boolean }[];
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { authorization: 'tma ' + initData(), ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Нет связи. Попробуй ещё раз');
  return data as T;
}

export const plural = (n: number, one: string, few: string, many: string) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
};
