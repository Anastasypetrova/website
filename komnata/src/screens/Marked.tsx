import { useState } from 'react';
import type { Ctx } from '../App';
import { api, plural, DAYS, REWARDS, type ListenResult } from '../api';
import { Icon, Lotus } from '../ui';
import { MILESTONES } from '../texts';

const FEELS = ['Спокойно', 'Легко', 'Тепло', 'Сложно'];

/** After the practice: the day is counted, maybe a reward or a new level, then a few words for the room. */
export function Marked({ ctx, medId, result }: { ctx: Ctx; medId: string; result: ListenResult }) {
  const { st } = ctx;
  const m = st.meds.find((x) => x.id === medId);
  const [dialog, setDialog] = useState<'reward' | 'level' | null>(result.reward ? 'reward' : result.level.after > result.level.before ? 'level' : null);
  const [feel, setFeel] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const c = result.circle;
  const lv = st.level;
  const left = c && c.period ? c.period - c.done : 0;

  const share = async () => {
    setBusy(true);
    const ok = await ctx.run(api(`/api/feed/${medId}`, { body: { feel, text } }));
    setBusy(false);
    if (ok) ctx.replace({ kind: 'feed', med: medId });
  };
  const afterReward = () => setDialog(result.level.after > result.level.before ? 'level' : null);

  return (
    <div className="overlay">
      <main className="page" style={{ paddingBottom: 30 }}>
        <section className="dark col" style={{ gap: 8, alignItems: 'center', textAlign: 'center', padding: 24 }}>
          <div className="glow" />
          <span style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--glow)', color: 'var(--dark)', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}><Icon name="check" size={30} /></span>
          <b style={{ fontSize: 22, position: 'relative' }}>{result.counted ? 'День засчитан' : 'Сегодня уже засчитано'}</b>
          <span className="muted" style={{ position: 'relative' }}>
            {result.milestone ? MILESTONES[result.milestone] : c?.finished ? 'Круг пройден без пропусков!' : c && c.period ? `До награды «${REWARDS[c.period].name}» ещё ${left} ${plural(left, DAYS)}` : m?.title}
          </span>
        </section>

        <section className="card col" style={{ gap: 12 }}>
          <b style={{ fontSize: 17 }}>Как ты после практики?</b>
          <div className="chips">
            {FEELS.map((f) => <button key={f} type="button" className={'chip' + (feel === f ? ' on' : '')} aria-pressed={feel === f} onClick={() => setFeel(feel === f ? '' : f)}>{f}</button>)}
          </div>
          <textarea className="field" placeholder="Пара слов для тех, кто практикует рядом (можно не писать)" value={text} maxLength={600} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn main" disabled={busy || (!feel && !text.trim())} onClick={share}>Поделиться в комнате</button>
          <button type="button" className="btn ghost small" onClick={ctx.close}>Не сейчас</button>
        </section>
      </main>

      {dialog === 'reward' && c && (
        <div className="veil">
          <div role="dialog" aria-label="Награда" className="dialog">
            <span style={{ width: 84, height: 84, borderRadius: 26, background: 'var(--glow)', color: 'var(--dark)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 32, fontWeight: 700 }}>{c.period}</span>
            <span className="eyebrow">Круг пройден без пропусков</span>
            <span style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>«{REWARDS[c.period].name}»</span>
            <span style={{ color: '#E9D3C2' }}>{REWARDS[c.period].what}</span>
            <button type="button" className="btn glow wide" onClick={() => { afterReward(); }}>Забрать награду</button>
            <button type="button" className="btn ghost small" style={{ color: '#F4B27E' }} onClick={() => ctx.go('rewards')}>Открыть награды</button>
          </div>
        </div>
      )}
      {dialog === 'level' && (
        <div className="veil">
          <div role="dialog" aria-label="Новый уровень" className="dialog">
            <Lotus level={lv.index} frac={1} />
            <span className="eyebrow">Новый уровень</span>
            <span style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>{lv.name}</span>
            <span style={{ color: '#E9D3C2' }}>Уже {lv.days} {plural(lv.days, DAYS)} практики. {lv.next ? `Следующий уровень - «${lv.next.name}», с ${lv.next.at}-го дня.` : 'Это высший уровень.'}</span>
            <button type="button" className="btn glow wide" onClick={() => setDialog(null)}>Дальше</button>
          </div>
        </div>
      )}
    </div>
  );
}
