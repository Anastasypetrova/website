import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  home: <path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" />,
  heart: <path d="M12 21c-5-3-8-6.5-8-10.5A4.5 4.5 0 0 1 12 8a4.5 4.5 0 0 1 8 2.5c0 4-3 7.5-8 10.5z" />,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3 2.7-5 6-5s6 2 6 5" /><path d="M16 5a3 3 0 0 1 0 6M17 15c2.5.4 4 2.2 4 5" /></>,
  gift: <><rect x="4" y="9" width="16" height="11" rx="1.5" /><path d="M3 9h18M12 9v11M12 9C10 5 6 5 6 7.5S9 9 12 9zm0 0c2-4 6-4 6-1.5S15 9 12 9z" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  chat: <path d="M4 5h16v11H9l-5 4z" />,
  back: <path d="M15 5l-7 7 7 7" />,
  play: <path d="M8 5v14l11-7z" fill="currentColor" stroke="none" />,
  book: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" />,
  pause: <path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none" />,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  key: <><circle cx="8" cy="14" r="4" /><path d="M11 11l8-8M16 6l3 3" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  flag: <path d="M5 21V4h11l-2 4 2 4H5" />,
  trash: <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12l5 5 9-10" />,
  back15: <><path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v4h4" /></>,
  fwd15: <><path d="M20 12a8 8 0 1 1-3-6.2" /><path d="M20 4v4h-4" /></>,
  music: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>
};

export function Icon({ name, size = 22 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

/** The lotus that grows with the level, inside a ring that fills up to the next level. */
export function Lotus({ level, frac, size = 92 }: { level: number; frac: number; size?: number }) {
  const C = 2 * Math.PI * 54;
  return (
    <div className="lotus" style={{ width: size, height: size }}>
      <svg aria-hidden="true" width={size} height={size} viewBox="0 0 120 120" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx="60" cy="60" r="54" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="6" />
        <circle cx="60" cy="60" r="54" fill="none" stroke="#F09A5B" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(Math.max(0.02, Math.min(1, frac)) * C).toFixed(1)} ${C.toFixed(1)}`} />
      </svg>
      <svg aria-hidden="true" width={size * 0.6} height={size * 0.6} viewBox="0 0 64 64">
        {level === 0 && <><path d="M12 50h40" stroke="#8C6A4E" strokeWidth="3" strokeLinecap="round" /><ellipse cx="32" cy="44" rx="8" ry="5.5" fill="#E2A367" /><path d="M27 42q5-3 10 0" stroke="#FBE3C8" strokeWidth="1.6" fill="none" strokeLinecap="round" /></>}
        {level === 1 && <><path d="M12 52h40" stroke="#8C6A4E" strokeWidth="3" strokeLinecap="round" /><path d="M32 52V30" stroke="#9CC096" strokeWidth="3" strokeLinecap="round" /><path d="M32 38q-14-2-16-14 13 0 16 14z" fill="#9CC096" /><path d="M32 32q12-2 14-12-12 0-14 12z" fill="#B9D8A9" /></>}
        {level === 2 && <><path d="M32 56V34" stroke="#9CC096" strokeWidth="3" strokeLinecap="round" /><path d="M32 46q-12 0-16-8 10-2 16 8z" fill="#9CC096" /><path d="M32 36c-8-6-8-16 0-26 8 10 8 20 0 26z" fill="#F4B27E" /><path d="M32 36c-3-6-3-14 0-22" stroke="#FBE3C8" strokeWidth="1.5" fill="none" /></>}
        {level === 3 && <><path d="M32 46c-6-8-6-20 0-32 6 12 6 24 0 32z" fill="#F4B27E" /><path d="M30 46c-10-2-16-12-16-24 10 4 15 12 16 24z" fill="#F09A5B" /><path d="M34 46c10-2 16-12 16-24-10 4-15 12-16 24z" fill="#F09A5B" /><path d="M28 47c-10 2-18-4-22-12 10-1 17 4 22 12zM36 47c10 2 18-4 22-12-10-1-17 4-22 12z" fill="#D9774A" /><path d="M14 52h36" stroke="#9CC096" strokeWidth="3" strokeLinecap="round" /></>}
        {level >= 4 && <><circle cx="32" cy="32" r="28" fill="#F09A5B" fillOpacity=".18" /><path d="M32 4v6M32 54v4M6 32h4M54 32h4M13 13l4 4M47 13l-4 4" stroke="#FBE3C8" strokeWidth="2" strokeLinecap="round" /><path d="M32 46c-6-8-6-20 0-32 6 12 6 24 0 32z" fill="#FFE1B8" /><path d="M30 46c-10-2-16-12-16-24 10 4 15 12 16 24z" fill="#F4B27E" /><path d="M34 46c10-2 16-12 16-24-10 4-15 12-16 24z" fill="#F4B27E" /><path d="M28 47c-10 2-18-4-22-12 10-1 17 4 22 12zM36 47c10 2 18-4 22-12-10-1-17 4-22 12z" fill="#F09A5B" /></>}
      </svg>
    </div>
  );
}

/** One bead per day of the circle: filled when done, a ring for today. */
export function Beads({ period, done, today }: { period: number; done: number; today: boolean }) {
  return (
    <div className="beads" aria-label={`Сделано ${done} из ${period}`}>
      {Array.from({ length: period }, (_, i) => (
        <span key={i} className={'bead' + (i < done ? ' on' : i === done && !today ? ' now' : '')} />
      ))}
    </div>
  );
}

export function Avatar({ name, color, size = 26 }: { name: string; color: string; size?: number }) {
  return <span className="avatar" style={{ width: size, height: size, background: color, fontSize: size * 0.45 }}>{(name || '?')[0]}</span>;
}

const COLORS = ['#3F7A5A', '#4A63A8', '#9A5B8E', '#B8582C', '#3F8A78', '#9A6431', '#C0645A', '#5A4F9A'];
export const colorFor = (s: string) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
