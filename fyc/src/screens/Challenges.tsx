import type { Ctx } from '../App';
import { api, plural, type Challenge, type Me } from '../api';
import { confirm, haptic, openLink } from '../tg';
import { ArtTile, dirColor, Icon } from '../ui';

function progressText(c: Challenge) {
  const d = `${c.progress} ${plural(c.progress, 'день', 'дня', 'дней')}`;
  return c.days ? `Отмечено ${d} из ${c.days}` : `Отмечено ${d}`;
}

export function Challenges({ ctx, embedded }: { ctx: Ctx; embedded?: boolean }) {
  const { me, setMe, run } = ctx;
  const mine = me.challenges.filter((c) => c.joined);
  const others = me.challenges.filter((c) => !c.joined && c.open);

  async function act(c: Challenge, op: 'join' | 'leave') {
    if (op === 'leave' && !(await confirm(`Выйти из челленджа «${c.name}»? Твои баллы останутся.`))) return;
    const m = await run(api<Me>(`/api/challenges/${c.id}/${op}`, { method: 'POST' }));
    if (m) {
      setMe(m);
      haptic(op === 'join' ? 'success' : 'light');
      if (op === 'join') ctx.toast('Ты в челлендже! Отмечайся на главной');
    }
  }

  return (
    <>
      {!embedded && (
        <div>
          <h1>Челленджи</h1>
          <p className="sub">Каждая отметка приносит баллы твоему камню</p>
        </div>
      )}

      {mine.length > 0 && (
        <section className="col">
          <h2 className="label">{embedded ? 'Мои челленджи' : 'Мои'}</h2>
          {mine.map((c) => (
            <div key={c.id} className="card">
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <ArtTile art={c.art} tile={c.tile} />
                <div className="col" style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <div style={{ fontSize: 16, fontWeight: 500 }}>{c.name}</div>
                  <div className="small muted">{c.rule}</div>
                </div>
                <button className="btn ghost small" onClick={() => act(c, 'leave')} style={{ color: 'var(--muted)', flex: 'none' }}>Выйти</button>
              </div>
              {c.days > 0 && (
                <div className="bar" style={{ height: 8 }}>
                  <div style={{ width: `${Math.min(100, Math.round((c.progress / c.days) * 100))}%`, background: dirColor(c.dir) }} />
                </div>
              )}
              <div className="small muted">{progressText(c)}{c.doneToday ? ' · сегодня ✓' : ''}</div>
              {c.group && (
                <button className="btn ghost small" onClick={() => openLink(c.group)}>
                  <Icon name="people" size={16} width={2} /> Группа челленджа
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="col">
        <h2 className="label">{mine.length ? 'Ещё челленджи' : 'Челленджи: выбери свой'}</h2>
        {others.length === 0 && <p className="muted" style={{ margin: 0 }}>Ты уже во всех челленджах. Новые появятся здесь.</p>}
        {others.map((c) => (
          <div key={c.id} className="card">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <ArtTile art={c.art} tile={c.tile} />
              <div className="col" style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <div style={{ fontSize: 16, fontWeight: 500 }}>{c.name}</div>
                <div className="small muted">{c.rule}</div>
                <div className="tiny muted">{c.days ? `${c.days} дней` : 'Без срока'} · {c.dirLabel} · +{c.points} за день</div>
              </div>
              <button className="btn small" onClick={() => act(c, 'join')} style={{ flex: 'none' }}>Начать</button>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
