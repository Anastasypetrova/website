import { useState } from 'react';
import { api, plural, DAYS, REWARDS, type State } from '../api';
import type { Ctx } from '../App';
import { Scene } from '../Scene';
import { Icon, Lotus } from '../ui';
import { ASK_TIME, REMIND_OFF, REMIND_ON, REMIND_PAUSED } from '../texts';

export function Today({ ctx }: { ctx: Ctx }) {
  const { st } = ctx;
  const lv = st.level;
  const frac = lv.next ? (lv.days - lv.from) / (lv.next.at - lv.from) : 1;
  const active = st.circles.filter((c) => c.status === 'active');
  const doneToday = active.filter((c) => c.markedToday).length;
  const med = (id: string) => st.meds.find((m) => m.id === id);
  // the circle closest to its reward
  const next = active.filter((c) => c.period).sort((a, b) => (a.period - a.done) - (b.period - b.done))[0];
  const [settings, setSettings] = useState(false);

  return (
    <main className="page">
      <div className="top" style={{ justifyContent: 'space-between' }}>
        <div className="col" style={{ gap: 2 }}>
          <span className="small">Комната медитаций</span>
          <h1>Привет, {ctx.session.user.firstName}</h1>
        </div>
        <button type="button" className="btn line small" onClick={() => setSettings(true)} aria-label="Напоминания">
          <Icon name="bell" size={18} /><span>{st.remind.mode === 'on' && st.remind.time ? st.remind.time : 'Время'}</span>
        </button>
      </div>

      <section className="dark col" style={{ gap: 14 }}>
        <div className="glow" />
        <div className="row" style={{ gap: 14, position: 'relative' }}>
          <Lotus level={lv.index} frac={frac} />
          <div className="col" style={{ gap: 3 }}>
            <span className="eyebrow">Уровень {lv.index + 1} из 5</span>
            <span style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.1 }}>{lv.name}</span>
            <span className="muted" style={{ fontSize: 13 }}>
              {lv.next ? `Ещё ${lv.next.at - lv.days} ${plural(lv.next.at - lv.days, DAYS)} практики до уровня «${lv.next.name}»` : 'Высший уровень. Ты светишь другим'}
            </span>
          </div>
        </div>
        <div className="steps" style={{ position: 'relative' }}>
          {lv.levels.map((_, i) => <span key={i} className={i <= lv.index ? 'on' : ''} />)}
        </div>
        {active.length > 0 && (
          <div className="col" style={{ gap: 4, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,.12)', position: 'relative' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontSize: 18, fontWeight: 700 }}>Сегодня {doneToday} из {active.length}</span>
              {next && <span style={{ fontSize: 13, fontWeight: 700, color: '#F4B27E' }}>«{REWARDS[next.period]?.name}» через {next.period - next.done} {plural(next.period - next.done, DAYS)}</span>}
            </div>
            <span className="muted" style={{ fontSize: 13 }}>
              {doneToday === active.length ? 'Всё сделано. Круги продолжаются, до завтра' : 'Послушай практики, чтобы круги не прервались'}
            </span>
          </div>
        )}
      </section>

      {active.length > 0 ? (
        <>
          <h2 style={{ fontSize: 18, padding: '4px 2px 0' }}>Мои круги</h2>
          {active.map((c) => {
            const m = med(c.med);
            if (!m) return null;
            return (
              <div key={c.id} className="list-item" style={{ padding: 10 }}>
                <button type="button" onClick={() => ctx.open({ kind: 'room', med: m.id })} style={{ border: 'none', background: 'none', padding: 0, display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 0, textAlign: 'left' }}>
                  <Scene id={m.scene} className="" style={{ flex: 'none', width: 52, height: 52, borderRadius: 14 }} />
                  <span className="grow">
                    <b style={{ fontSize: 15, lineHeight: 1.25 }}>{m.title}</b>
                    <span className="small">{c.period ? `День ${c.day} из ${c.period} · «${c.reward}»` : `Без срока · ${c.done} ${plural(c.done, ['практика', 'практики', 'практик'])}`}</span>
                    {c.period > 0 && <span className="bar"><i style={{ width: `${(c.done / c.period) * 100}%` }} /></span>}
                  </span>
                </button>
                {c.markedToday ? (
                  <span className="row small" style={{ color: '#3F7A5A', fontWeight: 700, flex: 'none' }}><Icon name="check" size={18} />Сделано</span>
                ) : (
                  <button type="button" className="btn main small" style={{ flex: 'none' }} onClick={() => ctx.open({ kind: 'player', med: m.id })} disabled={!m.playable}>
                    <Icon name="play" size={16} />{m.audio ? 'Слушать' : 'Открыть'}
                  </button>
                )}
              </div>
            );
          })}
        </>
      ) : (
        <section className="card col" style={{ gap: 10 }}>
          <b style={{ fontSize: 17 }}>Пока нет кругов</b>
          <p className="sub">Выбери медитацию и срок. Каждый день слушаешь её - растёт твой уровень, а в конце круга без пропусков ждёт награда.</p>
          <button type="button" className="btn ink" onClick={() => ctx.go('nastya')}>Медитации Анастасии</button>
          <button type="button" className="btn line" onClick={() => ctx.go('authors')}>Медитации других авторов</button>
        </section>
      )}

      {settings && <RemindSheet ctx={ctx} onClose={() => setSettings(false)} />}
    </main>
  );
}

export const TIMES = ['07:00', '08:00', '09:00', '12:00', '19:00', '21:00'];

/** Reminder time and on / pause / off. Used on «Сегодня» and after the first circle. */
export function RemindSheet({ ctx, onClose, first }: { ctx: Ctx; onClose: () => void; first?: boolean }) {
  const { st } = ctx;
  const [time, setTime] = useState(st.remind.time || '');
  const [own, setOwn] = useState(st.remind.time && !TIMES.includes(st.remind.time) ? st.remind.time : '');
  const save = async (body: Record<string, string>, msg?: string) => {
    const s = await ctx.run(api<State>('/api/settings', { body }));
    if (s) { ctx.setSt(s); if (msg) ctx.flash(msg); }
    return s;
  };
  return (
    <div className="veil" onClick={(e) => { if (e.target === e.currentTarget && !first) onClose(); }}>
      <div role="dialog" aria-label="Напоминания" className="card col" style={{ width: '100%', maxWidth: 420, gap: 12, padding: 18, borderRadius: 26, animation: 'pop .25s ease-out' }}>
        <b style={{ fontSize: 18, lineHeight: 1.3 }}>{ASK_TIME}</b>
        <p className="small">Время по твоему телефону. Напоминание придёт в боте, если сегодня ещё не было практики.</p>
        <div className="chips">
          {TIMES.map((t) => (
            <button key={t} type="button" className={'chip' + (time === t ? ' on' : '')} aria-pressed={time === t} onClick={() => { setTime(t); setOwn(''); }}>{t}</button>
          ))}
        </div>
        <label className="col" style={{ gap: 6 }}>
          <span className="small">Или своё время</span>
          <input className="field" type="time" value={own} onChange={(e) => { setOwn(e.target.value); setTime(e.target.value); }} />
        </label>
        <button type="button" className="btn ink" disabled={!/^\d\d:\d\d$/.test(time)} onClick={async () => {
          if (await save({ time, mode: 'on' }, `Буду напоминать в ${time}`)) onClose();
        }}>Сохранить</button>
        {!first && st.remind.time && (
          <div className="row">
            {st.remind.mode !== 'paused' && <button type="button" className="btn line small" style={{ flex: 1 }} onClick={async () => { if (await save({ mode: 'paused' }, REMIND_PAUSED)) onClose(); }}>Пауза</button>}
            {st.remind.mode !== 'off' && <button type="button" className="btn line small" style={{ flex: 1 }} onClick={async () => { if (await save({ mode: 'off' }, REMIND_OFF)) onClose(); }}>Выключить</button>}
            {st.remind.mode !== 'on' && <button type="button" className="btn line small" style={{ flex: 1 }} onClick={async () => { if (await save({ mode: 'on' }, REMIND_ON)) onClose(); }}>Включить</button>}
          </div>
        )}
        <button type="button" className="btn ghost small" onClick={async () => {
          if (first) await save({ mode: 'off' });
          onClose();
        }}>{first ? 'Без напоминаний' : 'Закрыть'}</button>
      </div>
    </div>
  );
}
