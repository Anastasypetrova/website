import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type ListenResult, type Session, type State } from './api';
import { Icon } from './ui';
import { setChrome } from './tg';
import { Today } from './screens/Today';
import { RoomList } from './screens/RoomList';
import { Room } from './screens/Room';
import { Player, TextPractice } from './screens/Player';
import { Marked } from './screens/Marked';
import { Feed } from './screens/Feed';
import { Rewards } from './screens/Rewards';
import { Admin } from './screens/Admin';
import { Locked } from './screens/Locked';

export type Tab = 'today' | 'nastya' | 'authors' | 'rewards' | 'admin';
export type Layer =
  | { kind: 'room'; med: string }
  | { kind: 'player'; med: string }
  | { kind: 'text'; med: string }
  | { kind: 'marked'; med: string; result: ListenResult }
  | { kind: 'feed'; med: string };

export interface Ctx {
  session: Session;
  st: State;
  setSt: (s: State) => void;
  open: (l: Layer) => void;
  close: () => void;
  replace: (l: Layer) => void;
  go: (t: Tab) => void;
  flash: (msg: string) => void;
  /** Run a request; on failure show its message. */
  run: <T>(p: Promise<T>) => Promise<T | null>;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [st, setSt] = useState<State | null>(null);
  const [error, setError] = useState<{ msg: string; code: string; subscribe?: string } | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [layers, setLayers] = useState<Layer[]>([]);
  const [toast, setToast] = useState('');
  const timer = useRef(0);

  const load = useCallback(() => {
    setError(null);
    api<Session>('/api/session', { body: { tz: -new Date().getTimezoneOffset() } })
      .then((s) => {
        setSession(s);
        setSt(s.state);
        if (!s.state.circles.some((c) => c.status === 'active')) setTab('nastya');
      })
      .catch((e: ApiError) => setError({ msg: e.message, code: e.code, subscribe: e.subscribe }));
  }, []);

  useEffect(() => { setChrome('#F4EEE7'); load(); }, [load]);

  // coming back to the app on another day: refresh the day and the circles
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible' && session) api<State>('/api/state').then(setSt).catch(() => {}); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [session]);

  const flash = useCallback((msg: string) => {
    clearTimeout(timer.current);
    setToast(msg);
    timer.current = window.setTimeout(() => setToast(''), 3200);
  }, []);

  if (error?.code === 'locked') return <Locked subscribe={error.subscribe} />;
  if (error) {
    return (
      <div className="app"><div className="center">
        <p style={{ fontSize: 17, fontWeight: 600 }}>{error.msg}</p>
        <button type="button" className="btn ink" onClick={load}>Попробовать ещё раз</button>
      </div></div>
    );
  }
  if (!session || !st) return <div className="app"><div className="center"><div className="spinner" aria-label="Загрузка" /></div></div>;

  const ctx: Ctx = {
    session, st, setSt, flash,
    open: (l) => setLayers((ls) => [...ls, l]),
    close: () => setLayers((ls) => ls.slice(0, -1)),
    replace: (l) => setLayers((ls) => [...ls.slice(0, -1), l]),
    go: (t) => {
      setLayers([]);
      setTab(t);
      if (t === 'rewards') try { localStorage.setItem('komnata-seen-rewards', String(st.rewards.length)); } catch { /* storage blocked */ }
    },
    run: async (p) => {
      try { return await p; } catch (e) { flash((e as Error).message); return null; }
    }
  };

  const seen = Number(localStorage.getItem('komnata-seen-rewards') || 0);
  const newRewards = Math.max(0, st.rewards.length - seen);
  const tabs: { id: Tab; label: string; icon: string; badge?: number }[] = [
    { id: 'today', label: 'Сегодня', icon: 'home' },
    { id: 'nastya', label: 'Анастасия', icon: 'heart' },
    { id: 'authors', label: 'Авторы', icon: 'people' },
    { id: 'rewards', label: 'Награды', icon: 'gift', badge: newRewards || undefined }
  ];
  if (session.admin) tabs.push({ id: 'admin', label: 'Админка', icon: 'chart' });

  return (
    <div className="app">
      {tab === 'today' && <Today ctx={ctx} />}
      {tab === 'nastya' && <RoomList ctx={ctx} who="nastya" />}
      {tab === 'authors' && <RoomList ctx={ctx} who="authors" />}
      {tab === 'rewards' && <Rewards ctx={ctx} />}
      {tab === 'admin' && session.admin && <Admin ctx={ctx} />}

      <nav className="tabs" aria-label="Разделы">
        {tabs.map((t) => (
          <button key={t.id} type="button" className={'tab' + (tab === t.id ? ' on' : '')} aria-current={tab === t.id ? 'page' : undefined} onClick={() => ctx.go(t.id)}>
            <Icon name={t.icon} />
            <span>{t.label}</span>
            {t.badge ? <span className="badge">{t.badge}</span> : null}
          </button>
        ))}
      </nav>

      {layers.map((l, i) => (
        <div key={i + l.kind} style={{ display: i === layers.length - 1 ? 'contents' : 'none' }}>
          {l.kind === 'room' && <Room ctx={ctx} medId={l.med} />}
          {l.kind === 'player' && <Player ctx={ctx} medId={l.med} />}
          {l.kind === 'text' && <TextPractice ctx={ctx} medId={l.med} />}
          {l.kind === 'marked' && <Marked ctx={ctx} medId={l.med} result={l.result} />}
          {l.kind === 'feed' && <Feed ctx={ctx} medId={l.med} />}
        </div>
      ))}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
