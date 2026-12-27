import { LOCKED } from '../texts';
import { openLink } from '../tg';

/** For people outside Samadhi Club: Anastasia's text and the way to subscribe. */
export function Locked({ subscribe }: { subscribe?: string }) {
  return (
    <div className="app">
      <div className="center" style={{ gap: 18 }}>
        <span style={{ width: 120, height: 120, borderRadius: '50%', overflow: 'hidden', display: 'block', boxShadow: '0 0 0 4px #F6E1D2' }}>
          <img src="/cover.jpg" alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </span>
        <h1 style={{ fontSize: 24 }}>Комната Медитаций</h1>
        <p className="sub" style={{ fontSize: 16, maxWidth: 360 }}>{LOCKED}</p>
        <button type="button" className="btn main" style={{ minWidth: 240 }} onClick={() => openLink(subscribe || 'https://t.me/tribute/app?startapp=sr53')}>Оформить подписку</button>
      </div>
    </div>
  );
}
