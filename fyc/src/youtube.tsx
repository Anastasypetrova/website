import { useEffect, useRef, useState } from 'react';
import { usePlayer } from './player';
import { webApp } from './tg';
import { Icon } from './ui';

/*
 * YouTube inside the app without ways out to YouTube: the player runs with its own controls hidden,
 * a transparent layer takes every tap (so the logo, title and end-screen videos can't be pressed),
 * and our buttons drive it through the IFrame API.
 */

declare global {
  interface Window { YT?: any; onYouTubeIframeAPIReady?: () => void }
}

let apiReady: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiReady) {
    apiReady = new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
  }
  return apiReady;
}

const fmt = (s: number) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(sec).padStart(2, '0');
};

export function YouTube({ id, title, onStart }: { id: string; title: string; onStart?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const yt = useRef<any>(null);
  const started = useRef(false);
  const audio = usePlayer();
  const [state, setState] = useState<'idle' | 'playing' | 'paused' | 'ended'>('idle');
  const [t, setT] = useState({ cur: 0, dur: 0 });
  const [full, setFull] = useState(false);
  const [loading, setLoading] = useState(false);
  const [begun, setBegun] = useState(false);

  useEffect(() => {
    let alive = true;
    loadApi().then((YT) => {
      if (!alive || !host.current) return;
      yt.current = new YT.Player(host.current, {
        videoId: id,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { controls: 0, rel: 0, playsinline: 1, modestbranding: 1, disablekb: 1, fs: 0, iv_load_policy: 3, cc_load_policy: 0, origin: location.origin },
        events: {
          onStateChange: (e: any) => {
            const S = YT.PlayerState;
            if (e.data === S.PLAYING) {
              setState('playing'); setLoading(false);
              if (!started.current) { started.current = true; setBegun(true); onStart?.(); }
            } else if (e.data === S.PAUSED) setState('paused');
            else if (e.data === S.ENDED) setState('ended');
            else if (e.data === S.BUFFERING) setLoading(true);
          }
        }
      });
    });
    return () => {
      alive = false;
      try { yt.current?.destroy(); } catch { /* already gone */ }
    };
  }, [id]);

  // progress while playing
  useEffect(() => {
    if (state !== 'playing') return;
    const tick = () => {
      const p = yt.current;
      if (p?.getCurrentTime) setT({ cur: p.getCurrentTime() || 0, dur: p.getDuration() || 0 });
    };
    tick();
    const i = setInterval(tick, 500);
    return () => clearInterval(i);
  }, [state]);

  // leave the app's full screen when the video closes
  useEffect(() => () => { if (full) exitFull(); }, [full]);

  function play() {
    const p = yt.current;
    if (!p?.playVideo) return;
    if (audio.playing) audio.toggle(); // one sound at a time
    if (state === 'ended') p.seekTo(0, true);
    setLoading(true);
    p.playVideo();
  }
  const toggle = () => (state === 'playing' ? yt.current?.pauseVideo() : play());
  const seek = (s: number) => {
    const p = yt.current;
    if (!p?.seekTo) return;
    const to = Math.min(Math.max(0, s), t.dur || s);
    p.seekTo(to, true);
    setT((x) => ({ ...x, cur: to }));
  };

  function enterFull() {
    setFull(true);
    try { if (webApp?.isVersionAtLeast?.('8.0')) (webApp as any).requestFullscreen?.(); } catch { /* not supported */ }
  }
  function exitFull() {
    setFull(false);
    try { if ((webApp as any)?.isFullscreen) (webApp as any).exitFullscreen?.(); } catch { /* not supported */ }
  }

  const cover = state === 'ended';

  return (
    <div style={full
      ? { position: 'fixed', inset: 0, zIndex: 60, background: '#000', display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }
      : { display: 'flex', flexDirection: 'column', borderRadius: 22, overflow: 'hidden', background: '#000' }}>
      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', maxHeight: full ? 'calc(100% - 64px)' : undefined, margin: full ? '0 auto' : undefined }}>
        <div ref={host} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
        {begun ? (
          /* after the first start: takes every tap, nothing inside YouTube can be pressed */
          <button onClick={toggle} aria-label={state === 'playing' ? 'Пауза' : `Смотреть: ${title}`}
            style={{ position: 'absolute', inset: 0, border: 'none', padding: 0, background: cover ? `#000 url(https://i.ytimg.com/vi/${id}/hqdefault.jpg) center / cover` : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {(cover || state === 'paused' || loading) && (
              <span style={{ width: 68, height: 68, borderRadius: '50%', background: 'rgba(0,0,0,.55)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {loading && !cover ? <span style={{ width: 28, height: 28, border: '3px solid rgba(255,255,255,.35)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin .8s linear infinite' }} /> : <Icon name="play" size={30} />}
              </span>
            )}
          </button>
        ) : (
          /* before it: iPhone lets only a tap on YouTube's own play button start a video, so only the title (top) and
             the YouTube links (bottom) are covered */
          <>
            <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '28%' }} />
            <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '24%' }} />
          </>
        )}
      </div>
      <div className="row" style={{ gap: 6, padding: '8px 10px', color: '#fff', background: '#000' }}>
        <button className="link-btn" onClick={toggle} aria-label={state === 'playing' ? 'Пауза' : 'Играть'} style={{ color: '#fff', width: 40, height: 40, justifyContent: 'center' }}>
          <Icon name={state === 'playing' ? 'pause' : 'play'} size={20} />
        </button>
        <button className="link-btn" onClick={() => seek(t.cur - 15)} aria-label="Назад на 15 секунд" style={{ color: '#fff', fontSize: 12, width: 36, height: 40, justifyContent: 'center' }}>−15</button>
        <input type="range" min={0} max={t.dur || 1} step={1} value={t.cur} onChange={(e) => seek(Number(e.target.value))} aria-label="Перемотка"
          style={{ flex: 1, minWidth: 0, accentColor: 'var(--accent)' }} />
        <button className="link-btn" onClick={() => seek(t.cur + 15)} aria-label="Вперёд на 15 секунд" style={{ color: '#fff', fontSize: 12, width: 36, height: 40, justifyContent: 'center' }}>+15</button>
        <span className="tiny" style={{ fontVariantNumeric: 'tabular-nums', opacity: 0.8, whiteSpace: 'nowrap' }}>{fmt(t.cur)}{t.dur ? ' / ' + fmt(t.dur) : ''}</span>
        <button className="link-btn" onClick={full ? exitFull : enterFull} aria-label={full ? 'Свернуть' : 'На весь экран'} style={{ color: '#fff', width: 40, height: 40, justifyContent: 'center' }}>
          <Icon name={full ? 'close' : 'expand'} size={18} />
        </button>
      </div>
    </div>
  );
}
