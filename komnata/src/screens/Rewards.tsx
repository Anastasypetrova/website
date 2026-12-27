import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, plural, DAYS, REWARDS, type State } from '../api';
import { Icon } from '../ui';

interface Question { id: number; text: string; answer: string; created_at: number; answered_at: number }

export function Rewards({ ctx }: { ctx: Ctx }) {
  const { st } = ctx;
  const u = st.unlocks;
  const has = (p: number) => st.rewards.some((r) => r.period === p);
  const count = (p: number) => st.rewards.filter((r) => r.period === p).length;
  const [questions, setQuestions] = useState<Question[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { if (u.dawn) api<Question[]>('/api/questions').then(setQuestions).catch(() => {}); }, [u.dawn]);

  const ask = async () => {
    const r = await ctx.run(api<{ state: State }>('/api/questions', { body: { text: q } }));
    if (r) { ctx.setSt(r.state); setQ(''); ctx.flash('Вопрос ушёл Анастасии. Ответ придёт в боте'); api<Question[]>('/api/questions').then(setQuestions).catch(() => {}); }
  };

  const items = [
    {
      p: 7, open: u.candle, body: u.candle && (st.extras.candle
        ? <button type="button" className="btn main small" onClick={() => ctx.open({ kind: 'player', med: 'reward7' })}><Icon name="play" size={16} />Слушать послание</button>
        : <span className="small">Анастасия скоро запишет послание</span>)
    },
    {
      p: 10, open: u.lamp, body: u.lamp && (st.extras.bonus?.ready
        ? <button type="button" className="btn main small" onClick={() => ctx.open({ kind: 'room', med: st.extras.bonus!.id })}><Icon name="play" size={16} />Открыть бонусную медитацию</button>
        : <span className="small">Бонусная медитация скоро появится</span>)
    },
    {
      p: 14, open: u.key, body: u.key && (st.extras.secret?.ready
        ? <button type="button" className="btn main small" onClick={() => ctx.open({ kind: 'room', med: st.extras.secret!.id })}><Icon name="key" size={16} />Войти в тайную комнату</button>
        : <span className="small">Тайная комната скоро откроется</span>)
    },
    { p: 21, open: u.dawn, body: null }
  ];

  return (
    <main className="page">
      <div className="col" style={{ gap: 4, padding: '2px 2px 0' }}>
        <h1 style={{ fontSize: 24 }}>Награды</h1>
        <p className="sub">За круг без пропусков. Срок выбираешь сам: чем длиннее круг, тем глубже награда.</p>
      </div>
      {items.map(({ p, open, body }) => (
        <section key={p} className="card col" style={{ gap: 10, opacity: open ? 1 : 0.86 }}>
          <div className="row" style={{ gap: 12 }}>
            <span style={{ flex: 'none', width: 46, height: 46, borderRadius: 14, background: open ? 'var(--accent)' : '#F1E7DC', color: open ? '#FFFFFF' : 'var(--accent-ink)', fontWeight: 700, fontSize: 17, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{p}</span>
            <span className="grow">
              <b style={{ fontSize: 16 }}>«{REWARDS[p].name}»</b>
              <span className="small">{REWARDS[p].what}</span>
            </span>
            <span className="small" style={{ flex: 'none', fontWeight: 700, color: open ? '#3F7A5A' : 'var(--mute)' }}>{open ? (count(p) > 1 ? `есть ×${count(p)}` : 'есть') : `круг ${p} ${plural(p, DAYS)}`}</span>
          </div>
          {body}
        </section>
      ))}

      {u.dawn && (
        <section className="dark col" style={{ gap: 10 }}>
          <div className="glow" />
          <span className="eyebrow" style={{ position: 'relative' }}>Рассвет</span>
          <b style={{ fontSize: 18, position: 'relative' }}>Вопрос Анастасии</b>
          {u.questionsLeft > 0 ? (
            <>
              <span className="muted" style={{ position: 'relative' }}>Задай любой вопрос о практике. Анастасия ответит лично, ответ придёт в боте.</span>
              <textarea className="field" style={{ position: 'relative' }} placeholder="Твой вопрос" value={q} maxLength={1500} onChange={(e) => setQ(e.target.value)} />
              <button type="button" className="btn glow" style={{ position: 'relative' }} disabled={q.trim().length < 5} onClick={ask}>Отправить вопрос</button>
            </>
          ) : <span className="muted" style={{ position: 'relative' }}>Следующий вопрос - за новый круг в 21 день.</span>}
          {questions.map((x) => (
            <div key={x.id} className="col" style={{ gap: 4, position: 'relative', padding: 12, borderRadius: 14, background: 'rgba(255,255,255,.08)' }}>
              <span style={{ fontSize: 14 }}>{x.text}</span>
              <span className="muted" style={{ fontSize: 13 }}>{x.answered_at ? `Ответ: ${x.answer}` : 'Ждёт ответа'}</span>
            </div>
          ))}
        </section>
      )}
      {!has(7) && !has(10) && !has(14) && !has(21) && (
        <p className="small" style={{ padding: '0 4px' }}>Пока наград нет. Выбери медитацию, срок и пройди круг без пропусков.</p>
      )}
    </main>
  );
}
