import type { CSSProperties, ReactNode } from 'react';
import { iconArt } from './art';
import type { Dir } from './api';

export const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  flame: 'M12 22c4 0 7-3 7-7 0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-4-3 2-5 5-5 8 0 4 3 7 7 7z',
  book: 'M4 5a2 2 0 0 1 2-2h5v18H6a2 2 0 0 1-2-2z M13 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5z',
  chat: 'M4 5h16v11H9l-5 4z',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3 20c0-3 2.7-5 6-5s6 2 6 5 M16 5a3 3 0 0 1 0 6 M17 15c2.5 0.4 4 2.2 4 5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  check: 'M5 12l5 5 9-10',
  back: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  send: 'M4 12l16-8-6 16-2-7z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4',
  play: 'M8 5v14l11-7z',
  pause: 'M7 5h3v14H7z M14 5h3v14h-3z',
  next: 'M5 5l10 7-10 7z M19 5v14',
  prev: 'M19 5L9 12l10 7z M5 5v14',
  queue: 'M4 6h16 M4 12h10 M4 18h10 M17 14v6l4-3z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  external: 'M14 4h6v6 M20 4l-9 9 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  ask: 'M4 6h16v10H8l-4 4z M12 9v3 M12 14.5v0.01',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13',
  stats: 'M4 20V10 M10 20V4 M16 20v-7 M3 20h18',
  close: 'M6 6l12 12 M18 6L6 18',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6 M12 17v.01',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  expand: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z M12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20a2 2 0 0 0 4 0',
  train: 'M6 7v10 M18 7v10 M3 9v6 M21 9v6 M6 12h12',
  food: 'M3 11h18 M5 11a7 7 0 0 0 14 0 M12 4v4 M8.5 5.5l1.2 2.3 M15.5 5.5l-1.2 2.3',
  care: 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z',
  energy: 'M13 2L4 14h7l-1 8 9-12h-7z',
  shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z M9 12l2 2 4-4',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z M11 18h2'
} as const;

export function Icon({ name, size = 20, width = 1.8, color = 'currentColor', style }: { name: keyof typeof ICONS; size?: number; width?: number; color?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Illustrated icon on a coloured tile (library sections, groups, challenges). */
export function ArtTile({ art, tile, size = 52, img = 40, radius = 16 }: { art: string; tile: string; size?: number; img?: number; radius?: number }) {
  return (
    <div className="tile" style={{ width: size, height: size, background: tile, borderRadius: radius }}>
      <img src={iconArt(art)} width={img} height={img} alt="" />
    </div>
  );
}

export const dirColor = (d: Dir) => `var(--${d})`;
export const dirInk = (d: Dir) => `var(--${d}-ink)`;

export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="steps">
      {items.map((t, i) => (
        <li key={i}>
          <span>{i + 1}</span>
          <span>{t}</span>
        </li>
      ))}
    </ol>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' on' : '')} onClick={() => onChange(!on)} />;
}

export function Loading() {
  return (
    <div className="center">
      <div className="spinner" />
    </div>
  );
}
