import { useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { AVATAR } from '../art';
import { ABOUT } from '../guide';
import { openLink } from '../tg';
import { Icon, ICONS, Loading, Steps } from '../ui';
import type { Material } from '../api';
import { PlayAll, Row, useLibrary } from './Library';
import { FoodBanner } from './Food';

type Part = 'about' | 'included' | 'cancel';

const BUTTONS: { id: Part; title: string; sub: string; icon: keyof typeof ICONS }[] = [
  { id: 'about', title: 'О клубе', sub: 'О чём клуб и кто его автор', icon: 'people' },
  { id: 'included', title: 'Что включено в подписку', sub: 'Подкасты, практики, сообщество', icon: 'book' },
  { id: 'cancel', title: 'Как отменить подписку', sub: 'В любой момент, в 3 шага', icon: 'close' }
];

export function Club({ ctx }: { ctx: Ctx }) {
  const [part, setPart] = useState<Part | null>(null);
  const items = useLibrary(ctx);
  const byId = new Map((items || []).map((m) => [m.id, m]));
  const favs = ctx.me.saved.map((id) => byId.get(id)).filter((m): m is Material => !!m);

  return (
    <>
      <div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 12, paddingTop: 8 }}>
        <img src={AVATAR} alt="" width={96} height={96} style={{ borderRadius: '50%', objectFit: 'cover', boxShadow: '0 0 0 3px var(--accent)' }} />
        <div>
          <h1>Forever Young Club</h1>
          <p className="sub">Молодость через тело · Анастасия Петрова</p>
        </div>
      </div>

      <section className="col">
        <div className="between">
          <h2 className="label">Моё избранное</h2>
          {favs.length > 0 && <span className="small muted">{favs.length}</span>}
        </div>
        {!items ? <Loading /> : favs.length === 0 ? (
          <div className="card" style={{ alignItems: 'center', textAlign: 'center' }}>
            <Icon name="heart" size={28} color="var(--accent-text)" />
            <span className="b">Здесь будет твоё избранное</span>
            <span className="small muted">Нажимай ♡ у подкаста, практики или видео в библиотеке, и они соберутся здесь.</span>
            <button className="btn ghost small" onClick={() => ctx.go('library')}>Открыть библиотеку</button>
          </div>
        ) : (
          <>
            <PlayAll list={favs} />
            {favs.map((m) => <Row key={m.id} ctx={ctx} m={m} list={favs} onOpen={() => ctx.openMaterial(m.id)} />)}
          </>
        )}
      </section>

      <FoodBanner ctx={ctx} />

      <section className="col">
        <h2 className="label">О клубе</h2>
        {BUTTONS.map((b) => (
          <button key={b.id} className="list-btn" onClick={() => setPart(b.id)}>
            <div className="tile" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--pill-bg)' }}>
              <Icon name={b.icon} size={22} color="var(--accent-text)" />
            </div>
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>{b.title}</span>
              <span className="tiny muted">{b.sub}</span>
            </div>
            <Icon name="right" size={18} color="var(--muted)" />
          </button>
        ))}
      </section>

      {part === 'about' && (
        <Sheet title="О клубе" onClose={() => setPart(null)}>
          <Text>{ABOUT.club}</Text>
          <div className="col" style={{ gap: 4 }}>
            <span className="small b">Об авторе</span>
            <Text>{ABOUT.author}</Text>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn small" style={{ flex: 1 }} onClick={() => ctx.openMaterial(ABOUT.startId)}>Начни с этого</button>
            <button className="btn ghost small" style={{ flex: 1 }} onClick={() => ctx.openMaterial(ABOUT.longevityId)}>Longevity list</button>
          </div>
        </Sheet>
      )}

      {part === 'included' && (
        <Sheet title="Что включено в подписку" onClose={() => setPart(null)}>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 15, lineHeight: 1.4, color: 'var(--body)' }}>
            {ABOUT.included.map((t) => <li key={t}>{t}</li>)}
          </ul>
        </Sheet>
      )}

      {part === 'cancel' && (
        <Sheet title="Как отменить подписку" onClose={() => setPart(null)}>
          <Text>Отменить можно в любой момент. Доступ останется до конца оплаченного месяца, потом канал закроется.</Text>
          <Steps items={['Открой бота Tribute и нажми «Menu»', 'На главном экране все твои подписки: выбери Forever Young Club', 'Нажми «Отменить подписку»']} />
          <button className="btn ghost" onClick={() => openLink('https://t.me/tribute')}>Открыть Tribute</button>
        </Sheet>
      )}
    </>
  );
}

const Text = ({ children }: { children: ReactNode }) => <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, color: 'var(--body)' }}>{children}</p>;

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onClick={onClose}
      style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 20, display: 'flex', alignItems: 'flex-end' }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', background: 'var(--bg)', borderRadius: '24px 24px 0 0', padding: '18px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '85%', overflowY: 'auto' }}>
        <div className="row">
          <h2 style={{ flex: 1 }}>{title}</h2>
          <button className="round-btn" onClick={onClose} aria-label="Закрыть"><Icon name="close" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
