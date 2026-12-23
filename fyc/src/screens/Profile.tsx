import { useState } from 'react';
import type { Ctx } from '../App';
import { api, plural, type Me } from '../api';
import { STONE_ART } from '../art';
import { openLink } from '../tg';
import { Icon, Steps, Switch } from '../ui';
import { AskCard } from './Groups';

export function Profile({ ctx, onBack }: { ctx: Ctx; onBack: () => void }) {
  const { me, session } = ctx;
  const [cancelOpen, setCancelOpen] = useState(false);

  async function setRemind(on: boolean) {
    const m = await ctx.run(api<Me>('/api/remind', { method: 'POST', body: { on } }));
    if (m) ctx.setMe(m);
  }

  return (
    <>
      <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={onBack}>
        <Icon name="back" size={18} /> Назад
      </button>

      <div className="row" style={{ gap: 16 }}>
        <div className="tile" style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--surface2)' }}>
          <img src={STONE_ART[me.stone.id]} width={48} height={48} alt="" />
        </div>
        <div className="col" style={{ gap: 4 }}>
          <h1 style={{ fontSize: 28 }}>{session.user.firstName}</h1>
          <div className="muted">{me.stone.name} · {me.streak} {plural(me.streak, 'день', 'дня', 'дней')} подряд · {me.total} {plural(me.total, 'балл', 'балла', 'баллов')}</div>
        </div>
      </div>

      {session.admin && (
        <button className="list-btn" onClick={() => ctx.go('admin')} style={{ background: 'var(--pill-bg)' }}>
          <Icon name="stats" size={22} color="var(--accent-text)" />
          <div className="col" style={{ flex: 1, gap: 2 }}>
            <span className="b">Админка</span>
            <span className="tiny muted">Статистика, материалы, челленджи, чат. Видишь только ты</span>
          </div>
          <Icon name="right" size={18} color="var(--muted)" />
        </button>
      )}

      <button className="list-btn" onClick={() => ctx.openGuide()}>
        <Icon name="help" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Как тут всё устроено</span>
          <span className="tiny muted">Что отмечать, как растёт камень, как слушать</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>
      <button className="list-btn" onClick={() => { localStorage.removeItem('fyc-welcomed'); location.reload(); }}>
        <Icon name="home" size={22} color="var(--accent-text)" />
        <span className="b" style={{ flex: 1 }}>Показать приветствие ещё раз</span>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>

      <section className="col">
        <h2 className="label">Связь с Анастасией</h2>
        <AskCard ctx={ctx} />
      </section>

      <section className="col">
        <h2 className="label">Напоминания</h2>
        <div className="card" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Icon name="bell" size={22} color="var(--accent-text)" />
          <div className="col" style={{ flex: 1, gap: 2 }}>
            <span className="b">Напомнить вечером</span>
            <span className="tiny muted">Бот напишет в 20:00, если за день ничего не отмечено</span>
          </div>
          <Switch on={me.remind} onChange={setRemind} label="Напоминать вечером" />
        </div>
      </section>

      <section className="col">
        <h2 className="label">Подписка</h2>
        <div className="card">
          <button onClick={() => setCancelOpen(!cancelOpen)} aria-expanded={cancelOpen}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', border: 'none', background: 'transparent', padding: 0, minHeight: 32, fontSize: 17, fontWeight: 500, textAlign: 'left' }}>
            Как отменить подписку
            <Icon name="right" size={18} style={{ transform: cancelOpen ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }} />
          </button>
          {cancelOpen && (
            <>
              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: 'var(--body)' }}>
                Отменить можно в любой момент. Доступ останется до конца оплаченного месяца, потом канал закроется.
              </p>
              <Steps items={['Открой бота Tribute и нажми «Menu»', 'На главном экране все твои подписки: выбери Forever Young Club', 'Нажми «Отменить подписку»']} />
              <button className="btn ghost" onClick={() => openLink('https://t.me/tribute')}>Открыть Tribute</button>
            </>
          )}
        </div>
      </section>
    </>
  );
}
