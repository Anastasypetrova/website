import { memo } from 'react';
import { FRAME, SCENE_NAMES, SYMBOLS, THEMES } from './scenes';

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, k: number) => {
  const x = hex(a), y = hex(b);
  return 'rgb(' + x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',') + ')';
};

function html(id: string) {
  const key = THEMES[id] ? id : 'izobilie';
  const t = THEMES[key];
  const glow = t.sky.match(/#[0-9A-Fa-f]{6}/g)!.pop()!;
  return FRAME
    .replace('{{ wallBg }}', `radial-gradient(ellipse 78% 68% at 50% 40%, ${mix(t.wall, glow, 0.24)} 0%, ${t.wall} 72%)`)
    .replace('{{ floorBg }}', `linear-gradient(180deg, ${mix(t.floor, glow, 0.1)} 0%, ${mix(t.floor, '#000000', 0.35)} 100%)`)
    .split('{{ light }}').join(t.light)
    .replace('{{ sky }}', t.sky)
    .replace('@@SYMBOL@@', SYMBOLS[key] || '');
}

/** The picture of a room: an arch with its own light and symbol, a cushion and two candles. */
export const Scene = memo(function Scene({ id, className, style }: { id: string; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={'scene ' + (className || '')} style={style} role="img" aria-label={SCENE_NAMES[id] || 'Комната'}
      dangerouslySetInnerHTML={{ __html: html(id) }} />
  );
});
