import type { Ctx } from '../App';
import { plural, PEOPLE, type Med } from '../api';
import { Scene } from '../Scene';
import { Avatar, Icon } from '../ui';

const herePeople = (m: Med) => (m.people ? `практикуют ${m.people} ${plural(m.people, PEOPLE)}` : '');

export function RoomList({ ctx, who }: { ctx: Ctx; who: 'nastya' | 'authors' }) {
  const { st } = ctx;
  const mine = new Map(st.circles.filter((c) => c.status === 'active').map((c) => [c.med, c]));
  const status = (m: Med) => {
    const c = mine.get(m.id);
    if (c) return c.period ? `твой круг · ${c.done} из ${c.period}` : `твой ритм · ${c.done}`;
    if (!m.playable) return 'скоро здесь будет аудио';
    return herePeople(m);
  };

  if (who === 'nastya') {
    const rooms = st.meds.filter((m) => !m.author && m.kind === 'room');
    const secret = st.meds.find((m) => m.kind === 'secret');
    return (
      <main className="page">
        <section className="dark col" style={{ gap: 10 }}>
          <div className="glow" />
          <span style={{ fontSize: 18, fontWeight: 700, position: 'relative' }}>Как это работает</span>
          {['Выбери медитацию: Анастасии или другого автора', 'Выбери срок: 7, 10, 14 или 21 день', 'Слушай практику каждый день прямо здесь. Круг без пропусков - награда'].map((t, i) => (
            <div key={i} className="row" style={{ alignItems: 'flex-start', gap: 10, position: 'relative' }}>
              <span style={{ flex: 'none', width: 22, height: 22, borderRadius: '50%', background: 'var(--glow)', color: 'var(--dark)', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
              <span className="muted" style={{ fontSize: 14 }}>{t}</span>
            </div>
          ))}
        </section>
        <div className="top">
          <span className="cover-dot"><img src="/cover.jpg" alt="" /></span>
          <div className="col" style={{ gap: 1 }}><h1 style={{ fontSize: 20 }}>Медитации Анастасии</h1><span className="small">{rooms.length} комнат{secret ? ' и тайная 12-я' : ''}</span></div>
        </div>
        <div className="grid">
          {rooms.map((m) => (
            <button key={m.id} type="button" className="tile" onClick={() => ctx.open({ kind: 'room', med: m.id })}>
              <span style={{ position: 'relative', display: 'block' }}>
                <Scene id={m.scene} />
                {mine.has(m.id) && <span className="tag">круг</span>}
              </span>
              <b>{m.title}</b>
              <span className="small">{status(m) || m.dur}</span>
            </button>
          ))}
          {secret && (
            <button type="button" className="tile" onClick={() => secret.open ? ctx.open({ kind: 'room', med: secret.id }) : ctx.flash('Тайная комната откроется за круг в 14 дней без пропусков')}>
              <span style={{ position: 'relative', display: 'block' }}>
                <Scene id="secret" />
                {!secret.open && <span className="lockmark"><Icon name="lock" size={28} /></span>}
              </span>
              <b>{secret.title}</b>
              <span className="small">{secret.open ? status(secret) : 'Ключ - за круг 14 дней без пропусков'}</span>
            </button>
          )}
        </div>
      </main>
    );
  }

  const byAuthor = new Map<number, { name: string; role: string; color: string; meds: Med[] }>();
  st.meds.filter((m) => m.author && m.kind === 'room').forEach((m) => {
    const a = m.author!;
    if (!byAuthor.has(a.id)) byAuthor.set(a.id, { ...a, meds: [] });
    byAuthor.get(a.id)!.meds.push(m);
  });
  return (
    <main className="page">
      <div className="col" style={{ gap: 4, padding: '2px 2px 0' }}>
        <h1 style={{ fontSize: 24 }}>Другие авторы</h1>
        <p className="sub">Медитации преподавателей, которых выбрала Анастасия. Всё работает так же: срок, круг, награда.</p>
      </div>
      {byAuthor.size === 0 && <div className="card sub">Скоро здесь появятся медитации других авторов.</div>}
      {[...byAuthor.values()].map((a) => (
        <section key={a.name} className="col" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 10, padding: '4px 2px 0' }}>
            <Avatar name={a.name} color={a.color} size={34} />
            <div className="col" style={{ gap: 0 }}><b>{a.name}</b><span className="small">{a.role}</span></div>
          </div>
          {a.meds.map((m) => (
            <button key={m.id} type="button" className="list-item" onClick={() => ctx.open({ kind: 'room', med: m.id })}>
              <Scene id={m.scene} style={{ width: 84, height: 84 }} />
              <span className="grow">
                <b style={{ fontSize: 15, lineHeight: 1.3 }}>{m.title}</b>
                <span className="small">{[m.dur, status(m)].filter(Boolean).join(' · ')}</span>
              </span>
              {mine.has(m.id) && <span className="tag" style={{ position: 'static', alignSelf: 'flex-start' }}>круг</span>}
            </button>
          ))}
        </section>
      ))}
    </main>
  );
}
