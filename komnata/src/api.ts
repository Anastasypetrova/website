import { initData } from './tg';

export interface Author { id: number; name: string; role: string; color: string }
/** As in the club: авторские, из подкастов, послания на день, других авторов. */
export type Section = 'author' | 'podcast' | 'day' | 'other';
export const SECTIONS: { id: Section; title: string; sub: string }[] = [
  { id: 'author', title: 'Авторские практики', sub: 'Большие медитации Анастасии' },
  { id: 'podcast', title: 'Практики из подкастов', sub: 'Короткие упражнения, 1-7 минут' },
  { id: 'day', title: 'Послания на день', sub: 'Пара минут, чтобы настроить день' },
  { id: 'other', title: 'Практики других авторов', sub: 'Техники, которые выбрала Анастасия' },
];
/** What the main button says: audio is listened to, a text is opened. */
export const actionWord = (m: { audio: boolean }) => (m.audio ? 'Слушать' : 'Открыть');

export interface Med {
  id: string; title: string; about: string; kind: 'room' | 'secret' | 'bonus'; section: Section; scene: string; author: Author | null;
  dur: string; audio: boolean; text: boolean; playable: boolean; open: boolean; people: number; today: number;
}
export interface Circle {
  id: number; med: string; period: number; done: number; status: 'active' | 'done' | 'broken' | 'stopped'; start: string;
  day: number; markedToday: boolean; listenedToday: boolean; brokenOn: number; reward: string;
}
export interface Reward { period: number; med: string; at: number; name: string; what: string }
export interface Level { index: number; name: string; days: number; next: { name: string; at: number } | null; from: number; levels: { name: string; at: number }[] }
export interface State {
  today: string; meds: Med[]; circles: Circle[]; markedToday: string[]; rewards: Reward[];
  unlocks: { candle: boolean; lamp: boolean; key: boolean; dawn: boolean; questionsLeft: number };
  extras: { candle: boolean; bonus: { id: string; ready: boolean } | null; secret: { id: string; ready: boolean } | null };
  level: Level; remind: { time: string; mode: 'on' | 'paused' | 'off' };
}
export interface Session { user: { id: number; firstName: string }; admin: boolean; mediaToken: string; state: State }
export interface ListenResult {
  counted: boolean; circle: { id: number; period: number; done: number; finished: boolean } | null;
  milestone: number; reward: number; level: { before: number; after: number; days: number };
}
export interface Post { id: number; name: string; feel: string; text: string; day: string; at: number; hearts: number; liked: boolean; reported: boolean; mine: boolean }

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = '', public subscribe = '') {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
      headers: { authorization: 'tma ' + initData(), ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
    });
  } catch {
    throw new ApiError(0, 'Нет связи. Попробуй ещё раз');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Нет связи. Попробуй ещё раз', data.code || '', data.subscribe || '');
  return data as T;
}

export const plural = (n: number, f: [string, string, string]) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return f[2];
  if (b > 1 && b < 5) return f[1];
  if (b === 1) return f[0];
  return f[2];
};
export const DAYS: [string, string, string] = ['день', 'дня', 'дней'];
export const PEOPLE: [string, string, string] = ['человек', 'человека', 'человек'];

export const REWARDS: Record<number, { name: string; what: string }> = {
  7: { name: 'Свеча', what: 'Аудио-послание от Анастасии' },
  10: { name: 'Лампа', what: 'Бонусная медитация, которой нет в комнатах' },
  14: { name: 'Ключ', what: 'Ключ к тайной 12-й комнате' },
  21: { name: 'Рассвет', what: 'Вопрос Анастасии вне очереди и ключ' }
};
