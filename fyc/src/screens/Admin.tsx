import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, plural, type Dir } from '../api';
import { confirm, openLink } from '../tg';
import { dirColor, Icon, ICONS, Loading, Switch } from '../ui';
import { SECTIONS } from './Library';

type ATab = 'stats' | 'content' | 'challenges' | 'chat';
const NAV: { id: ATab; label: string; icon: keyof typeof ICONS }[] = [
  { id: 'stats', label: 'Статистика', icon: 'stats' },
  { id: 'content', label: 'Материалы', icon: 'book' },
  { id: 'challenges', label: 'Челленджи', icon: 'flame' },
  { id: 'chat', label: 'Чат', icon: 'chat' }
];

export function Admin({ ctx, onExit }: { ctx: Ctx; onExit: () => void }) {
  const [tab, setTab] = useState<ATab>('stats');
  return (
    <>
      <main className="scroll">
        <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={onExit}>
          <Icon name="back" size={18} /> В приложение
        </button>
        {tab === 'stats' && <Stats ctx={ctx} />}
        {tab === 'content' && <Content ctx={ctx} />}
        {tab === 'challenges' && <ChallengesAdmin ctx={ctx} />}
        {tab === 'chat' && <ChatAdmin ctx={ctx} />}
      </main>
      <nav className="nav">
        {NAV.map((n) => (
          <button key={n.id} className={tab === n.id ? 'on' : ''} onClick={() => { setTab(n.id); document.querySelector('.scroll')?.scrollTo(0, 0); }}>
            <Icon name={n.icon} size={22} />
            {n.label}
          </button>
        ))}
      </nav>
    </>
  );
}

function useLoad<T>(ctx: Ctx, path: string): [T | null, () => void] {
  const [data, setData] = useState<T | null>(null);
  const load = () => { ctx.run(api<T>(path)).then((d) => d && setData(d)); };
  useEffect(load, [path]);
  return [data, load];
}

function Kpi({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="card" style={{ gap: 4, padding: 14 }}>
      <div className="small muted">{label}</div>
      <div style={{ fontSize: 30, lineHeight: 1.1 }}>{value}</div>
      {note && <div className="tiny muted">{note}</div>}
    </div>
  );
}

/* ---------------- Статистика ---------------- */

interface StatsData {
  opened: number; members: number; joins: number; leaves: number; acts: number;
  dirs: { dir: Dir; label: string; n: number; pct: number }[];
  chart: { day: string; label: string; n: number }[];
  top: { id: number; title: string; opens: number; finishedPct: number }[];
  misses: { q: string; n: number }[];
  streaks: { id: number; name: string; streak: number }[];
  streaks21: { id: number; name: string; streak: number }[];
}

function Stats({ ctx }: { ctx: Ctx }) {
  const [period, setPeriod] = useState('week');
  const [d] = useLoad<StatsData>(ctx, `/api/admin/stats?period=${period}`);
  const [hover, setHover] = useState<number | null>(null);
  const [winner, setWinner] = useState('');

  return (
    <>
      <div>
        <h1>Статистика</h1>
        <p className="sub">Как живёт клуб в приложении</p>
      </div>
      <div className="row" style={{ gap: 8 }}>
        {[['today', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц']].map(([id, l]) => (
          <button key={id} className={'chip' + (period === id ? ' on' : '')} style={{ flex: 1, justifyContent: 'center' }} onClick={() => setPeriod(id)}>{l}</button>
        ))}
      </div>
      {!d ? <Loading /> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
            <Kpi label="Открыли приложение" value={d.opened} note={`из ${d.members} в клубе`} />
            <Kpi label="Новые" value={'+' + d.joins} note="пришли в канал" />
            <Kpi label="Ушли" value={d.leaves} note="вышли из канала" />
            <Kpi label="Отметок" value={d.acts} note="действия и челленджи" />
          </div>

          <section className="card">
            <div className="between">
              <span style={{ fontSize: 17, fontWeight: 400 }}>Заходили в приложение</span>
              <span className="tiny muted">последние 7 дней</span>
            </div>
            <BarChart data={d.chart} hover={hover} setHover={setHover} />
          </section>

          <section className="card">
            <div className="between">
              <span style={{ fontSize: 17, fontWeight: 400 }}>Что отмечают</span>
              <span className="tiny muted">{d.acts} {plural(d.acts, 'отметка', 'отметки', 'отметок')}</span>
            </div>
            {d.dirs.map((x) => (
              <div key={x.dir} className="col" style={{ gap: 6 }}>
                <div className="between small"><span>{x.label}</span><span className="muted">{x.pct}% · {x.n}</span></div>
                <div className="bar" style={{ height: 8 }}><div style={{ width: `${x.pct}%`, background: 'var(--chart)' }} /></div>
              </div>
            ))}
          </section>

          <section className="col">
            <h2 className="label">Топ материалов</h2>
            {d.top.length === 0 && <p className="muted small" style={{ margin: 0 }}>Пока никто ничего не открывал за этот период.</p>}
            {d.top.map((t, i) => (
              <div key={t.id} className="list-btn" style={{ minHeight: 56 }}>
                <span className="muted" style={{ width: 18 }}>{i + 1}</span>
                <span style={{ flex: 1, minWidth: 0 }}>{t.title}</span>
                <span className="tiny muted" style={{ flex: 'none', textAlign: 'right' }}>{t.opens} откр.<br />{t.finishedPct}% до конца</span>
              </div>
            ))}
          </section>

          <section className="card">
            <span style={{ fontSize: 17, fontWeight: 400 }}>Искали, но не нашли</span>
            <span className="tiny muted" style={{ marginTop: -8 }}>За месяц. Идеи для новых подкастов</span>
            {d.misses.length === 0 ? <span className="small muted">Пока пусто</span> : (
              <div className="chips wrap">{d.misses.map((m) => <span key={m.q} className="pill" style={{ fontWeight: 400 }}>{m.q} · {m.n}</span>)}</div>
            )}
          </section>

          <section className="card">
            <span style={{ fontSize: 17, fontWeight: 400 }}>Самые длинные стрики</span>
            {d.streaks.length === 0 && <span className="small muted">Пока ни у кого нет</span>}
            {d.streaks.slice(0, 5).map((s) => (
              <div key={s.id} className="between"><span>{s.name}</span><span className="muted">{s.streak} {plural(s.streak, 'день', 'дня', 'дней')}</span></div>
            ))}
            <button className="btn" disabled={!d.streaks21.length}
              onClick={() => setWinner(d.streaks21[Math.floor(Math.random() * d.streaks21.length)].name)}>
              Разыграть подарок среди стриков 21+ ({d.streaks21.length})
            </button>
            {winner && <div className="pill" style={{ alignSelf: 'center', fontSize: 15 }}>Победитель: {winner}</div>}
          </section>
        </>
      )}
    </>
  );
}

function BarChart({ data, hover, setHover }: { data: { label: string; n: number }[]; hover: number | null; setHover: (i: number | null) => void }) {
  const max = Math.max(1, ...data.map((x) => x.n));
  const shown = hover ?? data.length - 1;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 170 }} onMouseLeave={() => setHover(null)}>
      {data.map((x, i) => (
        <button key={i} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} aria-label={`${x.label}: ${x.n}`}
          style={{ flex: 1, height: '100%', border: 'none', background: 'transparent', padding: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 6 }}>
          <span className="tiny" style={{ visibility: shown === i ? 'visible' : 'hidden', fontWeight: 500 }}>{x.n}</span>
          <div style={{ width: '100%', height: `${Math.max(2, (x.n / max) * 120)}px`, background: 'var(--chart)', borderRadius: '6px 6px 2px 2px', opacity: shown === i ? 1 : 0.85 }} />
          <span className="tiny muted">{x.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------------- Материалы ---------------- */

interface AMat {
  id: number; title: string; text: string; sec: string; kind: string; tags: string[]; dur: string; hasFile: boolean;
  pinned: boolean; hidden: boolean; isNew: boolean; postedAt: number; opens: number; finished: number; url: string;
}
const TAGS = ['тело', 'лицо', 'массаж', 'тренировки', 'йога', 'уход', 'питание', 'рецепты', 'биохакинг', 'исцеление'];
const SEC_ALL = [...SECTIONS.map((s) => ({ id: s.id, label: s.label })), { id: 'text', label: 'Пост' }];

function Content({ ctx }: { ctx: Ctx }) {
  const [list, reload] = useLoad<AMat[]>(ctx, '/api/admin/materials');
  const [filter, setFilter] = useState('all');
  const [edit, setEdit] = useState<AMat | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  if (!list) return <Loading />;
  if (edit) return <EditMat ctx={ctx} m={edit} onDone={() => { setEdit(null); reload(); }} />;

  const filters = [
    { id: 'all', label: 'Все', n: list.length },
    ...SECTIONS.map((s) => ({ id: s.id, label: s.label, n: list.filter((m) => m.sec === s.id).length })),
    { id: 'notag', label: 'Без темы', n: list.filter((m) => !m.tags.length).length }
  ];
  const s = q.trim().toLowerCase();
  const shown = list.filter((m) => (filter === 'all' || (filter === 'notag' ? !m.tags.length : m.sec === filter)) && (!s || m.title.toLowerCase().includes(s)));
  const noAudio = list.filter((m) => m.kind === 'audio' && !m.hasFile).length;

  async function backfill() {
    setBusy(true);
    const r = await ctx.run(api<{ done: number; failed: number; left: number; errors: string[] }>('/api/admin/backfill-audio', { method: 'POST' }));
    setBusy(false);
    if (r) {
      ctx.toast(r.errors.length ? `Не вышло: ${r.errors[0]}` : `Готово: ${r.done}. Осталось: ${r.left}`);
      reload();
    }
  }

  return (
    <>
      <div>
        <h1>Материалы</h1>
        <p className="sub">Библиотека приложения</p>
      </div>
      <div className="card" style={{ flexDirection: 'row', alignItems: 'center', background: 'var(--pill-bg)' }}>
        <Icon name="check" color="var(--accent-text)" width={2.4} />
        <span className="small" style={{ color: 'var(--accent-text)' }}>Новые посты из канала с аудио, видео или хэштегами появляются здесь сами. Тебе нужно только проверить раздел и темы.</span>
      </div>
      {noAudio > 0 && (
        <div className="card">
          <span className="small">Старых подкастов без звука в приложении: <b>{noAudio}</b>. Бот может подтянуть их из канала, тогда их можно будет слушать прямо здесь.</span>
          <button className="btn ghost small" onClick={backfill} disabled={busy}>{busy ? 'Подтягиваю…' : 'Подтянуть звук (по 15 штук)'}</button>
        </div>
      )}
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти по названию" aria-label="Найти материал" />
      <div className="chips">
        {filters.map((f) => <button key={f.id} className={'chip' + (filter === f.id ? ' on' : '')} onClick={() => setFilter(f.id)}>{f.label} · {f.n}</button>)}
      </div>
      <section className="col">
        {shown.map((m) => (
          <button key={m.id} className="list-btn" onClick={() => setEdit(m)} style={{ opacity: m.hidden ? 0.55 : 1 }}>
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {m.isNew && <span className="pill" style={{ padding: '2px 8px', fontSize: 11 }}>НОВОЕ</span>}
                {m.pinned && <span className="pill" style={{ padding: '2px 8px', fontSize: 11, background: 'var(--surface2)', color: 'var(--text)' }}>НАЧНИ ЗДЕСЬ</span>}
                {m.hidden && <span className="pill" style={{ padding: '2px 8px', fontSize: 11, background: 'var(--surface2)', color: 'var(--muted)' }}>СКРЫТ</span>}
              </div>
              <div style={{ fontSize: 15 }}>{m.title}</div>
              <div className="tiny muted">
                {SEC_ALL.find((x) => x.id === m.sec)?.label}{m.dur ? ' · ' + m.dur : ''} · {m.tags.length ? m.tags.map((t) => '#' + t).join(' ') : 'без темы'}
              </div>
            </div>
            <Icon name="right" size={18} color="var(--muted)" />
          </button>
        ))}
      </section>
    </>
  );
}

function EditMat({ ctx, m, onDone }: { ctx: Ctx; m: AMat; onDone: () => void }) {
  const [f, setF] = useState({ title: m.title, text: m.text, sec: m.sec, tags: m.tags, pinned: m.pinned, hidden: m.hidden });
  const [saving, setSaving] = useState(false);
  const allTags = [...new Set([...TAGS, ...m.tags])];

  async function save() {
    setSaving(true);
    const ok = await ctx.run(api(`/api/admin/materials/${m.id}`, { method: 'PUT', body: f }));
    setSaving(false);
    if (ok) {
      ctx.toast('Сохранено');
      onDone();
    }
  }

  return (
    <>
      <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={onDone}>
        <Icon name="back" size={18} /> Материалы
      </button>
      <label className="col" style={{ gap: 6 }}>
        <span className="small muted">Название в приложении</span>
        <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      </label>
      <label className="col" style={{ gap: 6 }}>
        <span className="small muted">Описание</span>
        <textarea className="input" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
      </label>
      <div className="small muted">
        {m.postedAt ? `Пост из канала от ${new Date(m.postedAt).toLocaleDateString('ru-RU')}. ` : ''}
        Открывали {m.opens} раз, дослушали {m.finished}.
      </div>
      <div className="col">
        <span className="small muted">Раздел</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 8 }}>
          {SEC_ALL.map((s) => <button key={s.id} className={'chip' + (f.sec === s.id ? ' on' : '')} style={{ justifyContent: 'center', borderRadius: 12 }} onClick={() => setF({ ...f, sec: s.id })}>{s.label}</button>)}
        </div>
      </div>
      <div className="col">
        <span className="small muted">Темы (хэштеги)</span>
        <div className="chips wrap">
          {allTags.map((t) => {
            const on = f.tags.includes(t);
            return <button key={t} className={'chip' + (on ? ' on' : '')} onClick={() => setF({ ...f, tags: on ? f.tags.filter((x) => x !== t) : [...f.tags, t] })}>#{t}</button>;
          })}
        </div>
      </div>
      <div className="card" style={{ gap: 14 }}>
        <div className="row">
          <div className="col" style={{ flex: 1, gap: 2 }}><span>Закрепить в «Начни здесь»</span><span className="tiny muted">Первое, что видят новенькие</span></div>
          <Switch on={f.pinned} onChange={(v) => setF({ ...f, pinned: v })} label="Закрепить" />
        </div>
        <div className="row">
          <div className="col" style={{ flex: 1, gap: 2 }}><span>Скрыть из приложения</span><span className="tiny muted">В канале пост останется</span></div>
          <Switch on={f.hidden} onChange={(v) => setF({ ...f, hidden: v })} label="Скрыть" />
        </div>
      </div>
      <button className="btn" onClick={save} disabled={saving || !f.title.trim()}>{saving ? 'Сохраняю…' : 'Сохранить'}</button>
      <button className="btn ghost" onClick={() => openLink(m.url)}><Icon name="external" size={18} /> Открыть пост в канале</button>
    </>
  );
}

/* ---------------- Челленджи ---------------- */

interface AChallenge { id: string; name: string; rule: string; days: number; dir: Dir; dirLabel: string; points: number; group: string; open: boolean; members: number; today: number; avgStreak: number }
const DIR_OPTS: { id: Dir; label: string }[] = [
  { id: 'train', label: 'Тренировки' }, { id: 'food', label: 'Питание' }, { id: 'care', label: 'Массаж, спа, уход' }, { id: 'energy', label: 'Энергия' }
];

function ChallengesAdmin({ ctx }: { ctx: Ctx }) {
  const [d, reload] = useLoad<{ challenges: AChallenge[]; remind: { on: boolean; text: string } }>(ctx, '/api/admin/challenges');
  const [form, setForm] = useState<null | { name: string; rule: string; task: string; days: string; group: string; dir: Dir }>(null);
  const [remindText, setRemindText] = useState<string | null>(null);

  if (!d) return <Loading />;

  async function toggle(c: AChallenge) {
    if (c.open && !(await confirm(`Поставить «${c.name}» на паузу? Новые участницы не смогут войти, те, кто уже внутри, останутся.`))) return;
    if (await ctx.run(api(`/api/admin/challenges/${c.id}`, { method: 'PUT', body: { open: !c.open } }))) reload();
  }
  async function create() {
    if (!form) return;
    if (await ctx.run(api('/api/admin/challenges', { method: 'POST', body: form }))) {
      setForm(null);
      ctx.toast('Челлендж создан');
      reload();
    }
  }
  async function saveRemind(on: boolean, text?: string) {
    if (await ctx.run(api('/api/admin/remind', { method: 'PUT', body: { on, text } }))) {
      setRemindText(null);
      reload();
    }
  }

  return (
    <>
      <div>
        <h1>Челленджи</h1>
        <p className="sub">Участницы, отметки и напоминания</p>
      </div>
      {d.challenges.map((c) => (
        <div key={c.id} className="card">
          <div className="between" style={{ alignItems: 'flex-start' }}>
            <div className="col" style={{ gap: 2 }}>
              <span style={{ fontSize: 17 }}>{c.name}</span>
              <span className="tiny muted">{c.days ? `${c.days} дней` : 'Без срока'} · {c.dirLabel} · +{c.points} баллов</span>
            </div>
            <span className="pill" style={c.open ? undefined : { background: 'var(--surface2)', color: 'var(--muted)' }}>{c.open ? 'Идёт' : 'Пауза'}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <div><div style={{ fontSize: 24 }}>{c.members}</div><div className="tiny muted">участниц</div></div>
            <div><div style={{ fontSize: 24 }}>{c.today}</div><div className="tiny muted">отметились сегодня</div></div>
            <div><div style={{ fontSize: 24 }}>{c.avgStreak}</div><div className="tiny muted">средний стрик</div></div>
          </div>
          <div className="bar" style={{ height: 8 }}><div style={{ width: `${c.members ? Math.round((c.today / c.members) * 100) : 0}%`, background: dirColor(c.dir) }} /></div>
          <div className="row" style={{ gap: 8 }}>
            {c.group && <button className="btn ghost small" style={{ flex: 1 }} onClick={() => openLink(c.group)}>Группа</button>}
            <button className="btn ghost small" style={{ flex: 1 }} onClick={() => toggle(c)}>{c.open ? 'Поставить на паузу' : 'Запустить'}</button>
          </div>
        </div>
      ))}

      {!form ? (
        <button className="btn ghost" style={{ borderStyle: 'dashed' }} onClick={() => setForm({ name: '', rule: '', task: '', days: '', group: '', dir: 'train' })}>+ Новый челлендж</button>
      ) : (
        <div className="card">
          <span style={{ fontSize: 17 }}>Новый челлендж</span>
          <input className="input" placeholder="Название" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <textarea className="input" placeholder="Правило: что делаем и как" value={form.rule} onChange={(e) => setForm({ ...form, rule: e.target.value })} />
          <input className="input" placeholder="Задание на день (видно на главной)" value={form.task} onChange={(e) => setForm({ ...form, task: e.target.value })} />
          <input className="input" placeholder="Сколько дней (пусто = без срока)" inputMode="numeric" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value.replace(/\D/g, '') })} />
          <input className="input" placeholder="Ссылка на группу в Телеграме" value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value })} />
          <span className="small muted">Куда идут баллы</span>
          <div className="chips wrap">
            {DIR_OPTS.map((o) => <button key={o.id} className={'chip' + (form.dir === o.id ? ' on' : '')} onClick={() => setForm({ ...form, dir: o.id })}>{o.label}</button>)}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost small" style={{ flex: 1 }} onClick={() => setForm(null)}>Отмена</button>
            <button className="btn small" style={{ flex: 1 }} onClick={create} disabled={!form.name.trim()}>Создать</button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="row">
          <div className="col" style={{ flex: 1, gap: 2 }}>
            <span style={{ fontSize: 17 }}>Напоминание от бота</span>
            <span className="tiny muted">В 20:00 тем, кто сегодня ничего не отметил</span>
          </div>
          <Switch on={d.remind.on} onChange={(v) => saveRemind(v)} label="Напоминание от бота" />
        </div>
        {remindText === null ? (
          <>
            <div className="bubble" style={{ background: 'var(--surface2)', maxWidth: '100%' }}>{d.remind.text}</div>
            <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setRemindText(d.remind.text)}>Изменить текст</button>
          </>
        ) : (
          <>
            <textarea className="input" value={remindText} onChange={(e) => setRemindText(e.target.value)} />
            <button className="btn small" onClick={() => saveRemind(d.remind.on, remindText)}>Сохранить текст</button>
          </>
        )}
      </div>
    </>
  );
}

/* ---------------- Чат ---------------- */

interface AChat {
  count: number; writers: number;
  reported: { id: number; userId: number; name: string; text: string; at: number; reports: number }[];
  recent: { id: number; userId: number; name: string; text: string; at: number }[];
  blocked: { id: number; name: string }[];
}

function ChatAdmin({ ctx }: { ctx: Ctx }) {
  const [d, reload] = useLoad<AChat>(ctx, '/api/admin/chat');
  if (!d) return <Loading />;
  const t = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  async function act(path: string, ask?: string) {
    if (ask && !(await confirm(ask))) return;
    if (await ctx.run(api(path, { method: 'POST' }))) reload();
  }

  return (
    <>
      <div>
        <h1>Чат</h1>
        <p className="sub">Порядок в общем чате FYC</p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
        <Kpi label="Сообщений сегодня" value={d.count} />
        <Kpi label="Писали сегодня" value={d.writers} />
      </div>

      {d.reported.length > 0 && (
        <section className="col">
          <h2 className="label">Жалобы · {d.reported.length}</h2>
          {d.reported.map((m) => (
            <div key={m.id} className="card" style={{ borderLeft: '3px solid var(--danger)' }}>
              <div className="between small"><span className="b">{m.name}</span><span className="muted">{t(m.at)} · пожаловались {m.reports}</span></div>
              <div style={{ fontSize: 15 }}>{m.text}</div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn small" style={{ flex: 1 }} onClick={() => act(`/api/admin/chat/${m.id}/delete`)}>Удалить</button>
                <button className="btn ghost small" style={{ flex: 1 }} onClick={() => act(`/api/admin/users/${m.userId}/block`, `Заблокировать ${m.name}? Она не сможет писать в чат.`)}>Заблокировать</button>
                <button className="btn ghost small" style={{ flex: 1 }} onClick={() => act(`/api/admin/chat/${m.id}/keep`)}>Оставить</button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="col">
        <h2 className="label">Последние сообщения</h2>
        {d.recent.length === 0 && <p className="muted small" style={{ margin: 0 }}>Пока никто не писал.</p>}
        {d.recent.map((m) => (
          <div key={m.id} className="card" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <div className="small"><span className="b">{m.name}</span> <span className="muted">{t(m.at)}</span></div>
              <div style={{ fontSize: 15, wordBreak: 'break-word' }}>{m.text}</div>
            </div>
            <button className="round-btn" style={{ width: 40, height: 40, borderRadius: 12 }} aria-label="Удалить сообщение" onClick={() => act(`/api/admin/chat/${m.id}/delete`, 'Удалить это сообщение?')}>
              <Icon name="trash" size={16} />
            </button>
          </div>
        ))}
      </section>

      {d.blocked.length > 0 && (
        <section className="col">
          <h2 className="label">Заблокированы</h2>
          {d.blocked.map((u) => (
            <div key={u.id} className="list-btn" style={{ minHeight: 56 }}>
              <span style={{ flex: 1 }}>{u.name}</span>
              <button className="btn ghost small" onClick={() => act(`/api/admin/users/${u.id}/unblock`)}>Разблокировать</button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
