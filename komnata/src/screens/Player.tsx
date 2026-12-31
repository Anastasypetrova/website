import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../App';
import { api, type ListenResult, type State } from '../api';
import { Scene } from '../Scene';
import { Icon } from '../ui';
import { guardClose, haptic, openLink } from '../tg';

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Full screen player. Listened to the end (95%) - the day counts by itself. */
export function Player({ ctx, medId }: { ctx: Ctx; medId: string }) {
  const m0 = ctx.st.meds.find((x) => x.id === medId);
  if (m0 && !m0.audio && m0.text) return <TextPractice ctx={ctx} medId={medId} />;
  return <AudioPlayer ctx={ctx} medId={medId} />;
}

const URL_RE = /(https?:\/\/[^\s]+)/g;
/** Text with links that open outside the app. */
function Linked({ text }: { text: string }) {
  return <>{text.split(URL_RE).map((part, i) => (i % 2
    ? <a key={i} href={part} onClick={(e) => { e.preventDefault(); openLink(part); }} style={{ color: 'var(--accent-ink)', wordBreak: 'break-all' }}>{part.includes('youtube.com') ? 'Смотреть видео на YouTube' : part}</a>
    : part))}</>;
}

/** A text practice: read it, do it, press the button - the day counts. With audio, it is the text to the practice, and the day counts by listening. */
export function TextPractice({ ctx, medId }: { ctx: Ctx; medId: string }) {
  const m = ctx.st.meds.find((x) => x.id === medId)!;
  const [body, setBody] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = ctx.st.markedToday.includes(medId);
  const markable = !m.audio;
  useEffect(() => {
    ctx.run(api<{ body: string }>(`/api/text/${medId}`)).then((r) => setBody(r ? r.body : ''));
  }, [medId]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = async () => {
    setBusy(true);
    haptic('success');
    const r = await ctx.run(api<{ result: ListenResult; state: State }>(`/api/listen/${medId}`, { body: {} }));
    setBusy(false);
    if (r) {
      ctx.setSt(r.state);
      ctx.replace({ kind: 'marked', med: medId, result: r.result });
    }
  };
  return (
    <div className="overlay">
      <main className="page" style={{ paddingBottom: 'calc(110px + env(safe-area-inset-bottom))' }}>
        <button type="button" className="back" onClick={ctx.close}><Icon name="back" size={18} /><span>Назад</span></button>
        <div className="col" style={{ gap: 4 }}>
          <span className="eyebrow" style={{ color: 'var(--accent)' }}>{markable ? 'Практика' : 'Текст к практике'}</span>
          <h1 style={{ fontSize: 24, lineHeight: 1.2 }}>{m.title}</h1>
          <span className="small">{m.author ? `${m.author.name}, ${m.author.role}` : 'Анастасия Петрова'}</span>
        </div>
        <article className="card" style={{ whiteSpace: 'pre-wrap', fontSize: 16, lineHeight: 1.6 }}>{body === null ? 'Загружаю…' : <Linked text={body} />}</article>
      </main>
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '12px 18px calc(16px + env(safe-area-inset-bottom))', background: 'linear-gradient(180deg, rgba(246,239,231,0) 0%, var(--bg) 30%)' }}>
        {!markable
          ? <button type="button" className="btn main" style={{ width: '100%' }} onClick={() => ctx.replace({ kind: 'player', med: medId })}><Icon name="play" size={18} />Слушать практику</button>
          : done
          ? <p className="sub" style={{ textAlign: 'center' }}>Сегодня уже засчитано ✓</p>
          : <button type="button" className="btn main" style={{ width: '100%' }} disabled={busy || body === null} onClick={finish}><Icon name="check" size={18} />Я сделал практику</button>}
      </div>
    </div>
  );
}

function AudioPlayer({ ctx, medId }: { ctx: Ctx; medId: string }) {
  const special = medId === 'reward7';
  const m = special ? null : ctx.st.meds.find((x) => x.id === medId);
  const title = special ? 'Аудио-послание от Анастасии' : m?.title || '';
  const author = special ? 'Награда «Свеча»' : m?.author ? `${m.author.name}, ${m.author.role}` : 'Анастасия Петрова';
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const sent = useRef(false);

  const finish = async () => {
    if (sent.current || special) return;
    sent.current = true;
    haptic('success');
    const r = await ctx.run(api<{ result: ListenResult; state: State }>(`/api/listen/${medId}`, { body: {} }));
    if (r) {
      ctx.setSt(r.state);
      ctx.replace({ kind: 'marked', med: medId, result: r.result });
    } else sent.current = false;
  };

  useEffect(() => {
    const a = audio.current!;
    a.src = `/api/media/${medId}?t=${encodeURIComponent(ctx.session.mediaToken)}`;
    a.play().catch(() => setPlaying(false));
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title, artist: author, album: 'Комната медитаций', artwork: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }] });
      } catch { /* older browsers */ }
    }
    return () => { a.pause(); guardClose(false); };
  }, [medId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { guardClose(playing); }, [playing]);

  const toggle = () => {
    const a = audio.current!;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };
  const seek = (d: number) => {
    const a = audio.current!;
    a.currentTime = Math.max(0, Math.min((a.duration || 0) - 1, a.currentTime + d));
  };

  return (
    <div className="overlay night">
      <audio ref={audio} preload="auto"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); setLoading(false); }}
        onCanPlay={() => setLoading(false)}
        onError={() => { setFailed(true); setLoading(false); }}
        onTimeUpdate={(e) => {
          const a = e.currentTarget;
          setT(a.currentTime);
          if (a.duration && a.currentTime / a.duration >= 0.95) finish();
        }}
        onEnded={finish} />
      <div style={{ position: 'absolute', inset: 0, opacity: 0.55 }}><Scene id={special ? 'rassvet' : m?.scene || 'izobilie'} style={{ position: 'absolute', inset: 0 }} /></div>
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(28,20,16,.2) 0%, rgba(28,20,16,.92) 62%)' }} />
      <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', padding: '18px 22px calc(28px + env(safe-area-inset-bottom))', gap: 14 }}>
        <button type="button" className="back" style={{ background: 'rgba(255,255,255,.14)', color: '#FBF3EA' }} onClick={ctx.close}><Icon name="back" size={18} /><span>Свернуть</span></button>
        <div style={{ flex: 1 }} />
        <div className="col" style={{ gap: 4 }}>
          <span className="eyebrow">{special ? 'Награда' : 'Сейчас звучит'}</span>
          <h1 style={{ fontSize: 26, lineHeight: 1.15 }}>{title}</h1>
          <span style={{ fontSize: 14, color: '#CDBFB4' }}>{author}</span>
        </div>
        {failed ? (
          <p style={{ color: '#F4B27E' }}>Не получилось загрузить аудио. Проверь интернет и попробуй ещё раз.</p>
        ) : (
          <>
            <input type="range" aria-label="Перемотка" min={0} max={dur || 1} step={1} value={t}
              onChange={(e) => { audio.current!.currentTime = Number(e.target.value); }}
              style={{ width: '100%', accentColor: '#F09A5B' }} />
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, color: '#CDBFB4' }}><span>{fmt(t)}</span><span>{loading ? 'загружаю…' : `-${fmt(Math.max(0, dur - t))}`}</span></div>
            <div className="row" style={{ justifyContent: 'center', gap: 28 }}>
              <button type="button" aria-label="Назад на 15 секунд" onClick={() => seek(-15)} style={{ border: 'none', background: 'none', color: '#FBF3EA', position: 'relative' }}><Icon name="back15" size={30} /><span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>15</span></button>
              <button type="button" aria-label={playing ? 'Пауза' : 'Играть'} onClick={toggle} style={{ width: 76, height: 76, borderRadius: '50%', border: 'none', background: '#F09A5B', color: '#2B1B13', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={playing ? 'pause' : 'play'} size={32} /></button>
              <button type="button" aria-label="Вперёд на 15 секунд" onClick={() => seek(15)} style={{ border: 'none', background: 'none', color: '#FBF3EA', position: 'relative' }}><Icon name="fwd15" size={30} /><span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>15</span></button>
            </div>
          </>
        )}
        {!special && <p style={{ textAlign: 'center', fontSize: 13, color: '#CDBFB4' }}>Дослушаешь до конца - день засчитается сам</p>}
      </div>
    </div>
  );
}
