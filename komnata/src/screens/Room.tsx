import { useState } from 'react';
import type { Ctx } from '../App';
import { api, plural, DAYS, PEOPLE, REWARDS, type State } from '../api';
import { Scene } from '../Scene';
import { Beads, Icon } from '../ui';
import { confirm } from '../tg';
import { ASK_PERIOD, NEW_CIRCLE, STOPPED, doorText } from '../texts';
import { RemindSheet } from './Today';

const PERIODS = [7, 10, 14, 21];

export function Room({ ctx, medId }: { ctx: Ctx; medId: string }) {
  const { st } = ctx;
  const m = st.meds.find((x) => x.id === medId);
  const [door, setDoor] = useState(false);
  const [askTime, setAskTime] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!m) return null;
  const circles = st.circles.filter((c) => c.med === m.id);
  const active = circles.find((c) => c.status === 'active');
  const last = circles.find((c) => c.status !== 'active');

  const take = async (period: number, again = false) => {
    setBusy(true);
    const s = await ctx.run(api<State>('/api/circles', { body: { med: m.id, period } }));
    setBusy(false);
    if (!s) return;
    ctx.setSt(s);
    if (again) ctx.flash(NEW_CIRCLE);
    setDoor(true);
    if (!s.remind.time && s.remind.mode !== 'off') setAskTime(true);
  };
  const stop = async () => {
    if (!active || !(await confirm('Выйти из круга? Отметки останутся, но награды за этот круг не будет.'))) return;
    const s = await ctx.run(api<State>(`/api/circles/${active.id}/stop`, { body: {} }));
    if (s) { ctx.setSt(s); ctx.flash(STOPPED); }
  };
  const listen = () => ctx.open({ kind: 'player', med: m.id });
  const [doorHead, doorBody] = doorText(m.title, m.people);

  const periodButtons = (again: boolean) => (
    <div className="col" style={{ gap: 8 }}>
      <div className="grid" style={{ gap: 8 }}>
        {PERIODS.map((p) => (
          <button key={p} type="button" className="card" disabled={busy} onClick={() => take(p, again)} style={{ textAlign: 'left', padding: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <b style={{ fontSize: 17 }}>{p} {plural(p, DAYS)}</b>
            <span className="small">награда «{REWARDS[p].name}»</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn line" disabled={busy} onClick={() => take(0, again)}>Без срока, в своём ритме</button>
    </div>
  );

  return (
    <div className="overlay">
      <main className="page" style={{ paddingBottom: 30 }}>
        <button type="button" className="back" onClick={ctx.close}><Icon name="back" size={18} /><span>Назад</span></button>
        <Scene id={m.scene} style={{ height: 250, borderRadius: 26, flex: 'none' }} />
        <div className="col" style={{ gap: 3, padding: '0 4px' }}>
          <h1 style={{ fontSize: 22, lineHeight: 1.2 }}>{m.title}</h1>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-ink)' }}>
            {m.author ? `${m.author.name}, ${m.author.role}` : 'Анастасия Петрова'}{m.dur ? ` · ${m.dur}` : ''}
          </span>
          <span className="sub">{m.people ? `Сейчас здесь практикуют ${m.people} ${plural(m.people, PEOPLE)}` : 'Будь первым в этой комнате'}{m.today ? ` · сегодня ${m.today}` : ''}</span>
          {m.about && <p className="sub" style={{ marginTop: 6 }}>{m.about}</p>}
        </div>

        {!m.playable && <div className="card sub">Анастасия скоро добавит сюда практику. Загляни чуть позже.</div>}

        {door && active && (
          <section className="dark col" style={{ gap: 10 }}>
            <div className="glow" />
            <b style={{ fontSize: 17, position: 'relative' }}>{doorHead}</b>
            <p className="muted" style={{ position: 'relative' }}>{doorBody}</p>
          </section>
        )}

        {active ? (
          <section className="card col" style={{ gap: 12 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b style={{ fontSize: 16 }}>{active.period ? `Круг ${active.period} ${plural(active.period, DAYS)}` : 'Без срока'}</b>
              <span className="small">{active.period ? `день ${active.day} из ${active.period}` : `${active.done} ${plural(active.done, ['практика', 'практики', 'практик'])}`}</span>
            </div>
            {active.period > 0 && <Beads period={active.period} done={active.done} today={active.markedToday} />}
            {active.period > 0 && (
              <div className="row" style={{ gap: 10, padding: 10, borderRadius: 14, background: '#FBF1E8' }}>
                <Icon name="gift" />
                <span className="small" style={{ color: 'var(--ink)' }}>
                  {active.period - active.done > 0 ? `До награды «${active.reward}» ещё ${active.period - active.done} ${plural(active.period - active.done, DAYS)}. ${REWARDS[active.period].what}.` : 'Сегодня последний день круга'}
                </span>
              </div>
            )}
            {active.markedToday
              ? <div className="row" style={{ color: '#3F7A5A', fontWeight: 700, justifyContent: 'center', padding: 6 }}><Icon name="check" />Сегодня уже сделано. До завтра</div>
              : <button type="button" className="btn main" disabled={!m.playable} onClick={listen}><Icon name="play" size={18} />{m.audio ? 'Слушать практику' : 'Открыть практику'}</button>}
            <p className="small" style={{ textAlign: 'center' }}>Дослушаешь до конца - день засчитается сам</p>
          </section>
        ) : (
          <section className="col" style={{ gap: 10 }}>
            {last?.status === 'broken' && (
              <div className="card col" style={{ gap: 6, background: '#FFF6F1', borderColor: '#F0C9B4' }}>
                <b>Круг прерван на {last.brokenOn}-м дне</b>
                <span className="sub">Награды за этот круг не будет, но каждая практика осталась с тобой. Начни новый круг, когда будешь готов.</span>
              </div>
            )}
            {last?.status === 'done' && (
              <div className="dark col" style={{ gap: 6 }}>
                <div className="glow" />
                <span className="eyebrow" style={{ position: 'relative' }}>Круг пройден</span>
                <b style={{ position: 'relative', fontSize: 18 }}>{last.period} {plural(last.period, DAYS)} без пропусков{last.reward ? ` · «${last.reward}»` : ''}</b>
                <span className="muted" style={{ position: 'relative' }}>Хочешь зайти на новый круг?</span>
              </div>
            )}
            <b style={{ fontSize: 17, padding: '2px 4px 0' }}>{ASK_PERIOD}</b>
            {periodButtons(!!last)}
            {m.playable && <button type="button" className="btn ghost" onClick={listen}>{m.audio ? 'Просто послушать, без круга' : 'Просто открыть, без круга'}</button>}
          </section>
        )}

        {m.audio && m.text && <button type="button" className="btn line" onClick={() => ctx.open({ kind: 'text', med: m.id })}><Icon name="book" size={18} />Текст к практике</button>}
        <button type="button" className="btn line" onClick={() => ctx.open({ kind: 'feed', med: m.id })}><Icon name="chat" size={18} />Отклики в комнате</button>
        {active && <button type="button" className="btn ghost small" onClick={stop}>Выйти из круга</button>}
      </main>
      {askTime && <RemindSheet ctx={ctx} first onClose={() => setAskTime(false)} />}
    </div>
  );
}
