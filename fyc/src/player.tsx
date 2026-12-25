import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type Material, type Me } from './api';
import { AVATAR } from './art';
import { Icon } from './ui';
import { guardClose, recall, remember } from './tg';

/**
 * One audio player for the whole app: a queue of podcasts that play one after another,
 * keeps playing while you move between tabs, and shows controls on the lock screen.
 */
interface PlayerApi {
  queue: Material[];
  index: number;
  playing: boolean;
  current: Material | null;
  /** Start playing these materials (only the ones that can play in the app), from the given one. */
  playList: (items: Material[], startId?: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  close: () => void;
}

const Ctx = createContext<PlayerApi | null>(null);
export const usePlayer = () => useContext(Ctx)!;

export function PlayerProvider({ mediaToken, onEarned, children }: { mediaToken: string; onEarned: (me: Me, points: number) => void; children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  // come back to the same podcast and minute after a trip to Telegram (paused: browsers need a tap to start sound)
  const saved = useRef(recall<{ queue: Material[]; index: number; time: number }>('player', 24 * 60));
  const [queue, setQueue] = useState<Material[]>(() => saved.current?.queue || []);
  const [index, setIndex] = useState(() => saved.current?.index || 0);
  const [playing, setPlaying] = useState(false);
  const current = queue[index] || null;
  const reported = useRef(new Set<number>());

  const playList = useCallback((items: Material[], startId?: number) => {
    const list = items.filter((m) => m.playable);
    if (!list.length) return;
    const i = Math.max(0, list.findIndex((m) => m.id === startId));
    setQueue(list);
    setIndex(i);
  }, []);

  // Load and start the current track whenever it changes.
  useEffect(() => {
    const a = audio.current;
    if (!a || !current) return;
    a.src = `/api/media/${current.id}?t=${encodeURIComponent(mediaToken)}`;
    const resume = saved.current;
    saved.current = null;
    if (resume && resume.queue[resume.index]?.id === current.id) {
      a.addEventListener('loadedmetadata', () => { a.currentTime = resume.time; }, { once: true });
      a.load();
      return;
    }
    a.play().catch(() => setPlaying(false));
    if (!reported.current.has(current.id)) {
      reported.current.add(current.id);
      api(`/api/plays/${current.id}`, { method: 'POST', body: { finished: false } }).catch(() => {});
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.title,
        artist: 'Forever Young Club',
        album: `${index + 1} из ${queue.length}`,
        artwork: [{ src: AVATAR, sizes: '640x640', type: 'image/jpeg' }]
      });
    }
  }, [current?.id, queue]);

  const next = useCallback(() => setIndex((i) => (i + 1 < queue.length ? i + 1 : i)), [queue.length]);
  const prev = useCallback(() => {
    const a = audio.current;
    if (a && a.currentTime > 5) a.currentTime = 0;
    else setIndex((i) => Math.max(0, i - 1));
  }, []);
  const toggle = useCallback(() => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }, []);
  const close = useCallback(() => {
    audio.current?.pause();
    setQueue([]);
    setIndex(0);
    remember('player', null);
  }, []);

  // remember the place every few seconds and when the app is hidden
  useEffect(() => {
    if (!queue.length) return;
    const save = () => remember('player', { queue, index, time: audio.current?.currentTime || 0 });
    save();
    const i = setInterval(save, 5000);
    document.addEventListener('visibilitychange', save);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', save); };
  }, [queue, index]);

  useEffect(() => guardClose(playing), [playing]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', toggle);
    ms.setActionHandler('pause', toggle);
    ms.setActionHandler('nexttrack', next);
    ms.setActionHandler('previoustrack', prev);
  }, [toggle, next, prev]);

  async function ended() {
    if (current) {
      const r = await api<{ earned: number; me: Me | null }>(`/api/plays/${current.id}`, { method: 'POST', body: { finished: true } }).catch(() => null);
      if (r?.me && r.earned) onEarned(r.me, r.earned);
    }
    if (index + 1 < queue.length) setIndex(index + 1);
    else setPlaying(false);
  }

  return (
    <Ctx.Provider value={{ queue, index, playing, current, playList, toggle, next, prev, close }}>
      {children}
      <audio ref={audio} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={ended} />
      <TimeSync audio={audio} />
    </Ctx.Provider>
  );
}

/* Progress of the current track, shared with the mini player. */
const timeListeners = new Set<(t: { cur: number; dur: number }) => void>();
let audioEl: HTMLAudioElement | null = null;
function TimeSync({ audio }: { audio: React.RefObject<HTMLAudioElement | null> }) {
  useEffect(() => {
    const a = audio.current;
    if (!a) return;
    audioEl = a;
    const fire = () => timeListeners.forEach((f) => f({ cur: a.currentTime, dur: a.duration || 0 }));
    a.addEventListener('timeupdate', fire);
    a.addEventListener('loadedmetadata', fire);
    return () => {
      a.removeEventListener('timeupdate', fire);
      a.removeEventListener('loadedmetadata', fire);
    };
  }, [audio]);
  return null;
}
function useTime() {
  const [t, setT] = useState({ cur: 0, dur: 0 });
  useEffect(() => {
    timeListeners.add(setT);
    return () => void timeListeners.delete(setT);
  }, []);
  return t;
}
const fmt = (s: number) => (!isFinite(s) ? '0:00' : s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** The bar above the bottom navigation while something is in the queue. */
export function MiniPlayer() {
  const p = usePlayer();
  const { cur, dur } = useTime();
  const [open, setOpen] = useState(false);
  if (!p.current) return null;
  const seek = (v: number) => {
    if (audioEl && dur) audioEl.currentTime = v;
  };
  return (
    <div style={{ borderTop: '1px solid var(--line)', background: 'var(--surface)', padding: '8px 14px 6px', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div className="row" style={{ gap: 8 }}>
        <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Очередь"
          style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', padding: 0, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 1, minHeight: 44, justifyContent: 'center' }}>
          <span style={{ fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.current.title}</span>
          <span className="tiny muted">{p.index + 1} из {p.queue.length} · {fmt(cur)} / {fmt(dur)}</span>
        </button>
        <button className="round-btn" style={{ width: 40, height: 40, border: 'none' }} onClick={p.prev} aria-label="Назад"><Icon name="prev" size={20} /></button>
        <button className="round-btn" style={{ width: 44, height: 44, border: 'none', background: 'var(--accent)', color: '#16111E' }} onClick={p.toggle} aria-label={p.playing ? 'Пауза' : 'Играть'}>
          <Icon name={p.playing ? 'pause' : 'play'} size={20} />
        </button>
        <button className="round-btn" style={{ width: 40, height: 40, border: 'none' }} onClick={p.next} disabled={p.index + 1 >= p.queue.length} aria-label="Дальше"><Icon name="next" size={20} /></button>
        <button className="round-btn" style={{ width: 36, height: 36, border: 'none', color: 'var(--muted)' }} onClick={p.close} aria-label="Закрыть плеер"><Icon name="close" size={16} /></button>
      </div>
      <input type="range" min={0} max={dur || 0} step={1} value={cur} onChange={(e) => seek(Number(e.target.value))} aria-label="Перемотка"
        style={{ width: '100%', accentColor: 'var(--accent)', height: 18, margin: 0 }} />
      {open && (
        <div className="col" style={{ gap: 2, maxHeight: 240, overflowY: 'auto', paddingBottom: 6 }}>
          {p.queue.map((m, i) => (
            <button key={m.id} onClick={() => p.playList(p.queue, m.id)}
              style={{ border: 'none', background: i === p.index ? 'var(--pill-bg)' : 'transparent', borderRadius: 10, padding: '8px 10px', textAlign: 'left', display: 'flex', gap: 10, minHeight: 40, alignItems: 'center' }}>
              <span className="tiny muted" style={{ width: 18 }}>{i + 1}</span>
              <span style={{ flex: 1, fontSize: 14, fontWeight: i === p.index ? 500 : 300 }}>{m.title}</span>
              <span className="tiny muted">{m.dur}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
