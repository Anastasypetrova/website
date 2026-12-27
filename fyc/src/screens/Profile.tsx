import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { addToHome, canAddToHome } from '../tg';
import { api, plural, type Me } from '../api';
import { STONE_ART } from '../art';
import { Icon, Switch } from '../ui';
import { Sheet } from './Club';
import { AskCard } from './Groups';

export function Profile({ ctx, onBack }: { ctx: Ctx; onBack: () => void }) {
  const { me, session } = ctx;
  const [homeOk, setHomeOk] = useState(false);
  const [rules, setRules] = useState(false);
  useEffect(() => { canAddToHome().then(setHomeOk); }, []);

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

      <button className="list-btn" onClick={() => ctx.go('club')}>
        <Icon name="heart" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Моё избранное{me.saved.length ? ` · ${me.saved.length}` : ''}</span>
          <span className="tiny muted">Сохранённые подкасты, практики и видео</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>
      <button className="list-btn" onClick={() => ctx.go('food')}>
        <Icon name="camera" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Мой дневник питания</span>
          <span className="tiny muted">Калории и БЖУ по фото, по дням</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>
      {homeOk && (
        <button className="list-btn" onClick={() => addToHome(() => { setHomeOk(false); ctx.toast('Готово! Клуб теперь на рабочем столе ♡'); })}>
          <Icon name="phone" size={22} color="var(--accent-text)" />
          <div className="col" style={{ flex: 1, gap: 2 }}>
            <span className="b">Добавить на рабочий стол</span>
            <span className="tiny muted">Иконка клуба на экране телефона, открывается в одно касание</span>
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
      <button className="list-btn" onClick={() => setRules(true)}>
        <Icon name="shield" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Правила и конфиденциальность</span>
          <span className="tiny muted">Какие данные хранятся и кто их видит</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>
      {rules && (
        <Sheet title="Правила и конфиденциальность" onClose={() => setRules(false)}>
          <iframe src={`/privacy.html?embed=1&theme=${document.documentElement.dataset.theme || 'light'}`} title="Правила и конфиденциальность"
            style={{ width: 'calc(100% + 40px)', margin: '0 -20px', height: '68vh', border: 'none', background: 'transparent' }} />
        </Sheet>
      )}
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

      <button className="list-btn" onClick={() => ctx.go('club')}>
        <Icon name="heart" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Клуб и подписка</span>
          <span className="tiny muted">О клубе, что включено, как отменить подписку</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>
    </>
  );
}
