import { useEffect, useRef, useState } from 'react';
import type { Dir } from '../api';
import { AVATAR, STONE_ART } from '../art';
import { ABOUT, DIR_GUIDE, HOW_TO, RULES, WELCOME } from '../guide';
import { dirColor, Icon } from '../ui';

const DIRS: Dir[] = ['train', 'food', 'care', 'energy'];

/** What counts in one direction: the list from guide.ts. */
export function DirList({ dir }: { dir: Dir }) {
  const g = DIR_GUIDE[dir];
  return (
    <div className="col" style={{ gap: 8 }}>
      <p className="small" style={{ margin: 0, color: 'var(--muted)', fontStyle: 'italic', lineHeight: 1.45 }}>{g.note}</p>
      <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.4, color: 'var(--body)' }}>
        {g.items.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

function Fold({ title, children, open, onToggle, lead }: { title: string; children: React.ReactNode; open: boolean; onToggle: () => void; lead?: React.ReactNode }) {
  return (
    <div style={{ borderTop: '1px solid var(--line)' }}>
      <button onClick={onToggle} aria-expanded={open}
        style={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 12, border: 'none', background: 'transparent', padding: '6px 0', textAlign: 'left', fontSize: 16, fontWeight: 400 }}>
        {lead}
        <span style={{ flex: 1 }}>{title}</span>
        <Icon name="right" size={18} color="var(--muted)" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
      </button>
      {open && <div style={{ padding: '0 0 14px' }}>{children}</div>}
    </div>
  );
}

/** Permanent block at the top of the library: how the app and the points work. */
export function GuideBlock({ startOpen, startDir }: { startOpen?: boolean; startDir?: Dir }) {
  const [open, setOpen] = useState(!!startOpen);
  const [part, setPart] = useState<string>(startDir || '');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (startOpen) setTimeout(() => ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  }, [startOpen]);
  const tog = (k: string) => setPart(part === k ? '' : k);

  return (
    <div ref={ref} className="card" style={{ gap: 0 }}>
      <button onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ display: 'flex', alignItems: 'center', gap: 12, border: 'none', background: 'transparent', padding: 0, minHeight: 52, textAlign: 'left' }}>
        <div className="tile" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--pill-bg)' }}>
          <Icon name="help" size={22} color="var(--accent-text)" />
        </div>
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 500 }}>Как тут всё устроено</span>
          <span className="tiny muted">Что отмечать, как растёт камень, как слушать</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
      </button>
      {open && (
        <div style={{ marginTop: 12 }}>
          <h3 className="label" style={{ margin: '4px 0 6px' }}>Что считается действием</h3>
          {DIRS.map((d) => (
            <Fold key={d} title={DIR_GUIDE[d].title} open={part === d} onToggle={() => tog(d)}
              lead={<span style={{ width: 10, height: 10, borderRadius: '50%', background: dirColor(d), flex: 'none' }} />}>
              <DirList dir={d} />
            </Fold>
          ))}
          <h3 className="label" style={{ margin: '18px 0 6px' }}>Правила</h3>
          {RULES.map((r) => (
            <Fold key={r.title} title={r.title} open={part === r.title} onToggle={() => tog(r.title)}>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: 'var(--body)' }}>{r.text}</p>
            </Fold>
          ))}
          <h3 className="label" style={{ margin: '18px 0 6px' }}>Что где</h3>
          {HOW_TO.map((r) => (
            <Fold key={r.title} title={r.title} open={part === r.title} onToggle={() => tog(r.title)}>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: 'var(--body)' }}>{r.text}</p>
            </Fold>
          ))}
        </div>
      )}
    </div>
  );
}

/** Permanent block at the top of the library: what the club is and who runs it. */
export function AboutBlock({ onOpen }: { onOpen: (id: number) => void }) {
  const [more, setMore] = useState(false);
  return (
    <div className="card" style={{ gap: 14 }}>
      <div className="row">
        <img src={AVATAR} alt="" width={52} height={52} style={{ borderRadius: '50%', objectFit: 'cover', boxShadow: '0 0 0 2px var(--accent)' }} />
        <div className="col" style={{ gap: 2 }}>
          <span style={{ fontSize: 17, fontWeight: 500 }}>О клубе</span>
          <span className="tiny muted">Forever Young Club · Анастасия Петрова</span>
        </div>
      </div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: 'var(--body)' }}>{ABOUT.club}</p>
      <div className="col" style={{ gap: 4 }}>
        <span className="small b">Об авторе</span>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: 'var(--body)' }}>{ABOUT.author}</p>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn small" style={{ flex: 1 }} onClick={() => onOpen(ABOUT.startId)}>Начни с этого</button>
        <button className="btn ghost small" style={{ flex: 1 }} onClick={() => onOpen(ABOUT.longevityId)}>Longevity list</button>
      </div>
      <Fold title="Что включено в подписку" open={more} onToggle={() => setMore(!more)}>
        <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 15, lineHeight: 1.4, color: 'var(--body)' }}>
          {ABOUT.included.map((t) => <li key={t}>{t}</li>)}
        </ul>
      </Fold>
    </div>
  );
}

/** Bottom sheet with what counts in one direction (from the "?" on the home screen). */
export function DirSheet({ dir, onClose }: { dir: Dir; onClose: () => void }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={DIR_GUIDE[dir].title} onClick={onClose}
      style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 20, display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', background: 'var(--bg)', borderRadius: '24px 24px 0 0', padding: '18px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '80%', overflowY: 'auto' }}>
        <div className="row">
          <div style={{ width: 40, height: 40, borderRadius: 12, background: dirColor(dir), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={dir} color="#16111E" />
          </div>
          <h2 style={{ flex: 1 }}>{DIR_GUIDE[dir].title}</h2>
          <button className="round-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={18} /></button>
        </div>
        <span className="small muted">Что считается действием · +10 баллов · до 3 раз в день</span>
        <DirList dir={dir} />
      </div>
    </div>
  );
}

/** Three welcome screens, shown once on the first visit. */
export function Welcome({ onDone }: { onDone: () => void }) {
  const [i, setI] = useState(0);
  const s = WELCOME[i];
  const last = i === WELCOME.length - 1;
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'absolute', inset: 0, zIndex: 30, background: 'var(--bg)', display: 'flex', flexDirection: 'column', padding: '20px 24px calc(24px + env(safe-area-inset-bottom))' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        {!last && <button className="link-btn" style={{ fontSize: 15, minHeight: 44, color: 'var(--muted)' }} onClick={onDone}>Пропустить</button>}
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 22 }}>
        <div style={{ height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {i === 0 && <img src={AVATAR} alt="" width={140} height={140} style={{ borderRadius: '50%', objectFit: 'cover', boxShadow: '0 0 0 3px var(--accent)' }} />}
          {i === 1 && (
            <div className="row" style={{ gap: 4 }}>
              {['quartz', 'jade', 'amber', 'amethyst', 'sapphire', 'emerald', 'pearl', 'diamond'].map((k, n) => (
                <img key={k} src={STONE_ART[k]} alt="" width={28 + n * 3} height={28 + n * 3} />
              ))}
            </div>
          )}
          {i === 2 && <img src="/art/icons/podcast.svg" alt="" width={120} height={120} />}
        </div>
        <h1>{s.title}</h1>
        <p style={{ margin: 0, fontSize: 17, lineHeight: 1.5, color: 'var(--body)', whiteSpace: 'pre-line' }}>{s.text}</p>
      </div>
      <div className="row" style={{ justifyContent: 'center', gap: 8, margin: '12px 0 18px' }} aria-hidden="true">
        {WELCOME.map((_, n) => <span key={n} style={{ width: n === i ? 22 : 8, height: 8, borderRadius: 4, background: n === i ? 'var(--accent)' : 'var(--track)', transition: 'width .2s' }} />)}
      </div>
      <button className="btn" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? 'Поехали' : 'Дальше'}</button>
    </div>
  );
}
