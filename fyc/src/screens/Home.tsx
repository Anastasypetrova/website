import { useState, useEffect, useMemo, useRef } from 'react';
import type { Ctx } from '../App';
import { api, plural, type Dir, type Me } from '../api';
import { STONE_ART } from '../art';
import { haptic } from '../tg';
import { dirColor, dirInk, Icon } from '../ui';
import { DirSheet, GuideBlock } from './Guide';

const ACTIONS: { dir: Dir; label: string }[] = [
  { dir: 'train', label: 'Тренировки' },
  { dir: 'food', label: 'Питание' },
  { dir: 'care', label: 'Массаж, спа, уход' },
  { dir: 'energy', label: 'Энергия' }
];
export const ACTION_LIMIT = 3;

/** Greeting line before anything is ticked: never a reproach. */
const DAY_LINE = 'Каждый день - маленький шаг любви к себе';
/** After something is ticked: one of these, picked at random each time the count changes. */
const DONE_LINES: ((n: string) => string)[] = [
  (n) => `Каждый день - маленькое действие: ${n} к любви к себе ♡`,
  (n) => `Сегодня ты уже подарила себе ${n} заботы ♡`,
  (n) => `Твоё тело говорит спасибо: ${n} любви сегодня ♡`,
  (n) => `Ты на пути к себе: уже ${n} сегодня ♡`,
  (n) => `Молодость любит заботу: сегодня ${n} для тела ♡`
];

export function StoneRing({ me, size = 124 }: { me: Me; size?: number }) {
  const r = 54, c = 2 * Math.PI * r;
  const frac = me.next ? Math.min(1, me.into / me.span) : 1;
  return (
    <svg width={size} height={size} viewBox="0 0 124 124" role="img" aria-label={`Твой камень: ${me.stone.name}`} style={{ flex: 'none' }}>
      <circle cx="62" cy="62" r={r} fill="none" stroke="var(--track)" strokeWidth="7" />
      <circle cx="62" cy="62" r={r} fill="none" stroke="var(--accent)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 62 62)" style={{ transition: 'stroke-dasharray .5s' }} />
      <circle cx="62" cy="62" r="40" fill="var(--surface2)" />
      <image href={STONE_ART[me.stone.id]} x="32" y="32" width="60" height="60" />
    </svg>
  );
}

export function Home({ ctx, guide, onGuideShown }: { ctx: Ctx; guide?: { dir?: Dir; n: number } | null; onGuideShown?: () => void }) {
  const guideRef = useRef<HTMLDivElement>(null);
  const [openAt, setOpenAt] = useState<{ dir?: Dir; n: number } | null>(null);
  // opened from a «?» or the profile: show the block expanded and scroll to it
  useEffect(() => {
    if (!guide) return;
    setOpenAt(guide);
    setTimeout(() => guideRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    onGuideShown?.();
  }, [guide?.n]);
  const { me, setMe, session, run, go } = ctx;
  const [busy, setBusy] = useState<string>('');
  const [sheet, setSheet] = useState<Dir | null>(null);
  const left = me.next ? me.next.at - me.total : 0;
  const [kcal, setKcal] = useState<number | null>(null);
  useEffect(() => {
    api<{ total: { kcal: number } }>('/api/food').then((d) => setKcal(d.total.kcal)).catch(() => setKcal(0));
  }, []);
  const doneLine = useMemo(() => {
    const n = me.actionsToday;
    if (!n) return DAY_LINE;
    return DONE_LINES[Math.floor(Math.random() * DONE_LINES.length)](`${n} ${plural(n, 'шаг', 'шага', 'шагов')}`);
  }, [me.actionsToday]);

  async function log(dir: Dir) {
    if (busy) return;
    setBusy(dir);
    const before = me.stone.id;
    const m = await run(api<Me>('/api/action', { method: 'POST', body: { dir } }));
    setBusy('');
    if (!m) return;
    setMe(m);
    if (m.stone.id !== before) {
      haptic('success');
      ctx.toast(`Новый камень: ${m.stone.name}!`);
    } else haptic();
  }

  async function check(id: string) {
    const m = await run(api<Me>(`/api/challenges/${id}/check`, { method: 'POST' }));
    if (m) {
      setMe(m);
      haptic();
    }
  }

  const mine = me.challenges.filter((c) => c.joined);

  return (
    <>
      <div>
        <h1>Привет, {session.user.firstName}</h1>
        <p className="sub">{doneLine}</p>
      </div>

      <div ref={guideRef} style={{ scrollMarginTop: 8 }}>
        <GuideBlock key={openAt?.n || 0} startOpen={!!openAt} startDir={openAt?.dir} />
      </div>

      <section className="card big" style={{ position: 'relative' }}>
        <button className="round-btn" onClick={() => ctx.openGuide()} aria-label="Как растёт камень"
          style={{ position: 'absolute', top: 10, right: 10, width: 40, height: 40, border: 'none', color: 'var(--muted)' }}>
          <Icon name="help" size={20} />
        </button>
        <div className="row" style={{ gap: 18 }}>
          <StoneRing me={me} />
          <div className="col" style={{ gap: 6, minWidth: 0 }}>
            <div className="label" style={{ fontSize: 12 }}>Твой камень</div>
            <div style={{ fontSize: 26, lineHeight: 1.1 }}>{me.stone.name}</div>
            <div className="small muted">
              {me.next ? `${left} ${plural(left, 'балл', 'балла', 'баллов')} до ${me.next.gen}` : 'Вся коллекция собрана!'}
            </div>
            <div className="pill">
              <Icon name="flame" size={14} width={2.2} />
              {me.streak} {plural(me.streak, 'день', 'дня', 'дней')} подряд
            </div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '14px 16px' }}>
          {me.skills.map((s) => (
            <div key={s.dir} className="col" style={{ gap: 6 }}>
              <div className="between small">
                <span className="b">{s.label}</span>
                <span className="muted" style={{ flex: 'none' }}>ур. {s.lvl}</span>
              </div>
              <div className="bar"><div style={{ width: `${s.pct}%`, background: dirColor(s.dir) }} /></div>
            </div>
          ))}
        </div>
      </section>

      <section className="col">
        <div className="between">
          <h2 className="label">Коллекция камней</h2>
          <span className="small muted">{me.stone.index + 1} из {me.stones.length}</span>
        </div>
        <div className="chips">
          {me.stones.map((s, i) => {
            const got = i <= me.stone.index;
            const cur = i === me.stone.index;
            return (
              <div key={s.id} style={{ flex: 'none', width: 76, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '12px 4px 10px', borderRadius: 18, background: 'var(--surface)', boxShadow: cur ? 'inset 0 0 0 2px var(--accent)' : 'none' }}>
                <img src={STONE_ART[s.id]} width={44} height={44} alt="" style={got ? undefined : { opacity: 0.3, filter: 'grayscale(1)' }} />
                <span className="tiny b" style={got ? undefined : { color: 'var(--muted)' }}>{s.name}</span>
                <span className="muted" style={{ fontSize: 11 }}>{s.at === 0 ? 'старт' : `от ${s.at}`}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }} aria-label="Эта неделя">
        {me.week.map((d, i) => (
          <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div className="tiny muted" style={{ fontWeight: 400 }}>{d.label}</div>
            <div style={{
              width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: d.state === 'done' ? 'var(--accent)' : 'transparent',
              border: d.state === 'today' ? '2px dashed var(--accent)' : d.state === 'done' ? 'none' : '1px solid var(--border)',
              opacity: d.state === 'future' ? 0.5 : 1
            }}>
              {d.state === 'done' && <Icon name="check" size={16} width={3} color="#16111E" />}
            </div>
          </div>
        ))}
      </section>

      <button onClick={() => go('food')} aria-label="Открыть дневник питания"
        style={{ position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: '18px 18px', border: 'none', borderRadius: 24, textAlign: 'left', color: '#16111E', background: 'linear-gradient(135deg, #ffd38a 0%, #e3b05a 55%, #e8956a 100%)', boxShadow: '0 8px 24px rgba(227,176,90,.35)' }}>
        <div aria-hidden style={{ position: 'absolute', right: -30, top: -30, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255,255,255,.22)' }} />
        <div className="col" style={{ flex: 1, gap: 6, position: 'relative' }}>
          <span style={{ alignSelf: 'flex-start', fontSize: 11, fontWeight: 600, letterSpacing: '.08em', padding: '3px 8px', borderRadius: 999, background: 'rgba(255,255,255,.55)' }}>НОВОЕ</span>
          <span style={{ fontSize: 21, fontWeight: 500, lineHeight: 1.15 }}>Дневник питания</span>
          <span style={{ fontSize: 13, lineHeight: 1.35, opacity: 0.8 }}>Напиши, что на тарелке, и сфоткай. Посчитаю калории и БЖУ</span>
          <span style={{ fontSize: 14, fontWeight: 600 }}>{kcal === null ? '\u00a0' : kcal ? `Сегодня: ${kcal} ккал` : 'Сегодня пока пусто'}</span>
        </div>
        <div style={{ position: 'relative', flex: 'none', width: 60, height: 60, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(0,0,0,.12)' }}>
          <Icon name="camera" size={28} color="#16111E" />
        </div>
      </button>

      <section className="col">
        <div className="between">
          <h2>Отметить действие</h2>
          <span className="small muted">+10 баллов</span>
        </div>
        <p className="small muted" style={{ margin: '-4px 0 0' }}>Сделала? Нажми. Сомневаешься? Загляни в «?»</p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
          {ACTIONS.map((a) => {
            const n = me.todayCounts[a.dir];
            const full = n >= ACTION_LIMIT;
            return (
              <div key={a.dir} style={{ position: 'relative' }}>
                <button onClick={() => log(a.dir)} disabled={full || busy === a.dir}
                  style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10, minHeight: 112, padding: 14, border: 'none', borderRadius: 20, background: 'var(--surface)', textAlign: 'left', opacity: full ? 0.6 : 1 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: dirColor(a.dir), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={a.dir} color="#16111E" />
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 500, lineHeight: 1.25, paddingRight: 8 }}>{a.label}</div>
                  <div className="tiny muted" style={{ marginTop: -6 }}>{full ? 'На сегодня всё' : `Сегодня: ${n}`}</div>
                </button>
                <button onClick={() => setSheet(a.dir)} aria-label={`Что считается: ${a.label}`}
                  style={{ position: 'absolute', top: 6, right: 6, width: 40, height: 40, border: 'none', background: 'transparent', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="help" size={18} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="col">
        <h2>Мои челленджи сегодня</h2>
        {mine.length === 0 && (
          <button className="list-btn" onClick={() => go('groups')}>
            <span style={{ flex: 1 }}>Ты пока не в челлендже. Выбери свой</span>
            <Icon name="right" />
          </button>
        )}
        {mine.map((c) => (
          <button key={c.id} className="list-btn" onClick={() => check(c.id)} aria-pressed={c.doneToday}>
            <div className={'check' + (c.doneToday ? ' on' : '')}>{c.doneToday && <Icon name="check" size={16} width={3} color="#16111E" />}</div>
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <div style={{ fontSize: 15, fontWeight: 400, textDecoration: c.doneToday ? 'line-through' : 'none', color: c.doneToday ? 'var(--muted)' : undefined }}>{c.task}</div>
              <div className="tiny muted">{c.name}</div>
            </div>
            <div className="tiny b" style={{ flex: 'none', padding: '5px 9px', borderRadius: 999, background: 'var(--surface2)', color: dirInk(c.dir) }}>+{c.points} {c.dirLabel}</div>
          </button>
        ))}
      </section>
      {sheet && <DirSheet dir={sheet} onClose={() => setSheet(null)} />}
    </>
  );
}
