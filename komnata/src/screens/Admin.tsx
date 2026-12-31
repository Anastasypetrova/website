import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, SECTIONS, type Section, type State } from '../api';
import { Scene } from '../Scene';
import { SCENE_NAMES } from '../scenes';
import { Avatar, Icon } from '../ui';
import { confirm } from '../tg';

type Part = 'stats' | 'meds' | 'rewards' | 'feed';

interface Stats {
  listened: number; active: number; done: number; broken: number; users: number; opened: number;
  top: { title: string; n: number; author: boolean }[]; levels: { name: string; n: number; pct: number }[];
  badges: { questions: number; reports: number };
}
interface AdminMed { id: string; title: string; about: string; kind: string; section: Section; body: string; scene: string; authorId: number; authorName: string; hidden: boolean; audio: boolean; hasAudio: boolean; playable: boolean; tooBig: boolean; dur: string; today: number }
interface AuthorRow { id: number; name: string; role: string; color: string }
interface Upload { id: number; name: string; dur: string; tooBig: boolean; at: number }
interface MedsData { meds: AdminMed[]; authors: AuthorRow[]; uploads: Upload[]; scenes: string[] }

const LEVEL_COLORS = ['#E2C9AE', '#B9D8A9', '#F4B27E', '#D9774A', '#8E3F1C'];
const AUTHOR_COLORS = ['#5A4F9A', '#3F8A78', '#9A6431', '#C0645A', '#4A63A8', '#3F7A5A'];

export function Admin({ ctx }: { ctx: Ctx }) {
  const [part, setPart] = useState<Part>('stats');
  const [badges, setBadges] = useState({ questions: 0, reports: 0 });
  return (
    <main className="page">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ fontSize: 24 }}>Админка</h1>
        <span style={{ fontSize: 12, fontWeight: 600, padding: '6px 10px', borderRadius: 999, background: '#F6E1D2', color: 'var(--accent-ink)' }}>только для тебя</span>
      </div>
      <div className="seg" role="tablist" aria-label="Разделы админки">
        {([['stats', 'Цифры'], ['meds', 'Практики'], ['rewards', 'Награды'], ['feed', 'Отклики']] as [Part, string][]).map(([id, label]) => {
          const b = id === 'rewards' ? badges.questions : id === 'feed' ? badges.reports : 0;
          return (
            <button key={id} type="button" role="tab" aria-selected={part === id} className={part === id ? 'on' : ''} onClick={() => setPart(id)} style={{ position: 'relative' }}>
              {label}{b ? <span className="badge" style={{ top: -4, right: 2 }}>{b}</span> : null}
            </button>
          );
        })}
      </div>
      {part === 'stats' && <StatsPart ctx={ctx} onBadges={setBadges} />}
      {part === 'meds' && <MedsPart ctx={ctx} />}
      {part === 'rewards' && <RewardsPart ctx={ctx} />}
      {part === 'feed' && <FeedPart ctx={ctx} />}
    </main>
  );
}

function StatsPart({ ctx, onBadges }: { ctx: Ctx; onBadges: (b: { questions: number; reports: number }) => void }) {
  const [period, setPeriod] = useState('week');
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => {
    api<Stats>(`/api/admin/stats?period=${period}`).then((x) => { setS(x); onBadges(x.badges); }).catch((e) => ctx.flash(e.message));
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <div className="center"><div className="spinner" /></div>;
  const max = Math.max(1, ...s.top.map((t) => t.n));
  const kpis = [
    [s.listened, 'человек слушали медитации'], [s.active, 'кругов идёт сейчас'],
    [s.done, 'кругов пройдено без пропусков'], [s.broken, 'кругов прервано'],
    [s.opened, 'заходили в приложение'], [s.users, 'всего участников клуба в комнате']
  ] as const;
  return (
    <>
      <div className="chips" role="tablist" aria-label="Период">
        {[['day', 'Сегодня'], ['week', 'Неделя'], ['month', 'Месяц']].map(([id, l]) => (
          <button key={id} type="button" role="tab" aria-selected={period === id} className={'chip' + (period === id ? ' on' : '')} onClick={() => setPeriod(id)} style={{ flex: 1 }}>{l}</button>
        ))}
      </div>
      <div className="grid" style={{ gap: 10 }}>
        {kpis.map(([v, l]) => (
          <div key={l} className="card col" style={{ gap: 4 }}><b style={{ fontSize: 28, lineHeight: 1 }}>{v}</b><span className="small" style={{ color: 'var(--soft)' }}>{l}</span></div>
        ))}
      </div>
      <section className="card col" style={{ gap: 12 }}>
        <b style={{ fontSize: 16 }}>Что слушают больше всего</b>
        {s.top.length === 0 && <span className="small">Пока никто не дослушал практику за этот период.</span>}
        {s.top.map((t) => (
          <div key={t.title} className="col" style={{ gap: 5 }}>
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}><span style={{ fontWeight: 600 }}>{t.title}</span><span className="small">{t.n}</span></div>
            <div className="bar" style={{ height: 8 }}><i style={{ width: `${(t.n / max) * 100}%`, background: t.author ? '#6F8FB8' : 'var(--accent)' }} /></div>
          </div>
        ))}
        <div className="row small" style={{ gap: 14 }}>
          <span className="row" style={{ gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--accent)' }} />Анастасия</span>
          <span className="row" style={{ gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: '#6F8FB8' }} />Другие авторы</span>
        </div>
      </section>
      <section className="card col" style={{ gap: 10 }}>
        <b style={{ fontSize: 16 }}>Уровни участников</b>
        <div style={{ display: 'flex', height: 14, borderRadius: 9, overflow: 'hidden', background: '#F1E7DC' }}>
          {s.levels.map((l, i) => <span key={l.name} style={{ width: `${l.pct}%`, background: LEVEL_COLORS[i] }} />)}
        </div>
        <div className="chips" style={{ gap: '6px 14px' }}>
          {s.levels.map((l, i) => <span key={l.name} className="row small" style={{ gap: 6, color: 'var(--ink)' }}><i style={{ width: 10, height: 10, borderRadius: 3, background: LEVEL_COLORS[i] }} />{l.name} · {l.n}</span>)}
        </div>
      </section>
    </>
  );
}

function MedsPart({ ctx }: { ctx: Ctx }) {
  const [data, setData] = useState<MedsData | null>(null);
  const [seg, setSeg] = useState<Section>('author');
  const [edit, setEdit] = useState<Partial<AdminMed> | null>(null);
  const load = () => api<MedsData>('/api/admin/meds').then(setData).catch((e) => ctx.flash(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const refreshApp = () => api<State>('/api/state').then(ctx.setSt).catch(() => {});

  if (!data) return <div className="center"><div className="spinner" /></div>;
  if (edit) return <MedForm ctx={ctx} data={data} med={edit} onDone={(changed) => { setEdit(null); if (changed) { load(); refreshApp(); } }} />;

  const list = data.meds.filter((m) => m.kind === 'room' && m.section === seg);
  const toggle = async (m: AdminMed) => {
    const ok = await ctx.run(api(`/api/admin/meds/${m.id}/${m.hidden ? 'show' : 'hide'}`, { body: {} }));
    if (ok) { ctx.flash(m.hidden ? 'Снова видно в приложении' : 'Скрыто из приложения'); load(); refreshApp(); }
  };
  return (
    <>
      {data.uploads.length > 0 && (
        <div className="card col" style={{ gap: 6, background: '#FBF1E8' }}>
          <b>Новые файлы из бота: {data.uploads.length}</b>
          <span className="small">Открой медитацию и выбери файл в поле «Аудио». Или добавь новую медитацию.</span>
        </div>
      )}
      <div className="chips">
        {SECTIONS.map((x) => (
          <button key={x.id} type="button" className={'chip' + (seg === x.id ? ' on' : '')} onClick={() => setSeg(x.id)}>
            {x.title.replace('Практики ', '').replace('из подкастов', 'Из подкастов').replace('других авторов', 'Других авторов')} · {data.meds.filter((m) => m.kind === 'room' && m.section === x.id).length}
          </button>
        ))}
      </div>
      <button type="button" className="btn line" style={{ border: '1.5px dashed var(--accent)', color: 'var(--accent)', background: 'transparent' }}
        onClick={() => setEdit({ title: '', scene: 'nidra', section: seg, authorId: 0, about: '', body: '' })}>
        <Icon name="plus" size={18} />Добавить практику
      </button>
      {list.map((m) => (
        <div key={m.id} className="list-item" style={{ opacity: m.hidden ? 0.55 : 1 }}>
          <button type="button" onClick={() => setEdit(m)} style={{ border: 'none', background: 'none', padding: 0, display: 'flex', gap: 10, alignItems: 'center', flex: 1, minWidth: 0, textAlign: 'left' }}>
            <Scene id={m.scene} style={{ flex: 'none', width: 52, height: 52, borderRadius: 14 }} />
            <span className="grow">
              <b style={{ fontSize: 14, lineHeight: 1.3 }}>{m.title}</b>
              <span className="small" style={{ color: m.playable ? undefined : '#9A3B1A' }}>
                {[m.authorName, m.hasAudio ? `аудио · ${m.dur}` : m.body ? 'текст' : m.tooBig ? 'файл больше 20 МБ' : 'нет ни аудио, ни текста', `сегодня ${m.today}`].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
          <button type="button" role="switch" aria-checked={!m.hidden} aria-label="Показывать в приложении" className={'switch' + (m.hidden ? '' : ' on')} onClick={() => toggle(m)}><span /></button>
        </div>
      ))}
      <p className="small" style={{ padding: '0 4px' }}>Как добавить аудио: пришли файл боту в личку (mp3 до 20 МБ). Он появится здесь, в поле «Аудио» у практики. Текстовую практику просто впиши в поле «Текст практики».</p>
    </>
  );
}

function MedForm({ ctx, data, med, onDone }: { ctx: Ctx; data: MedsData; med: Partial<AdminMed>; onDone: (changed: boolean) => void }) {
  const [title, setTitle] = useState(med.title || '');
  const [about, setAbout] = useState(med.about || '');
  const [authorId, setAuthorId] = useState(med.authorId || 0);
  const [scene, setScene] = useState(med.scene || 'nidra');
  const [section, setSection] = useState<Section>(med.section || 'author');
  const [body, setBody] = useState(med.body || '');
  const [uploadId, setUploadId] = useState(0);
  const [newAuthor, setNewAuthor] = useState<{ name: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const isRoom = !med.kind || med.kind === 'room';

  const addAuthor = async () => {
    if (!newAuthor?.name.trim()) return;
    const ok = await ctx.run(api('/api/admin/authors', { body: { ...newAuthor, color: AUTHOR_COLORS[data.authors.length % AUTHOR_COLORS.length] } }));
    if (ok) {
      const fresh = await api<MedsData>('/api/admin/meds');
      data.authors.splice(0, data.authors.length, ...fresh.authors);
      const a = fresh.authors.find((x) => x.name === newAuthor.name.trim());
      if (a) setAuthorId(a.id);
      setNewAuthor(null);
    }
  };
  const save = async () => {
    setBusy(true);
    const ok = await ctx.run(api('/api/admin/meds', { body: { id: med.id, title, about, authorId, scene, section, body, uploadId: uploadId || undefined } }));
    setBusy(false);
    if (ok) { ctx.flash(med.id ? 'Сохранено' : `Готово: «${title}» уже в приложении`); onDone(true); }
  };

  return (
    <>
      <button type="button" className="back" onClick={() => onDone(false)}><Icon name="back" size={18} /><span>Назад</span></button>
      <h2 style={{ fontSize: 22 }}>{med.id ? 'Практика' : 'Новая практика'}</h2>
      {isRoom && (
        <div className="col">
          <span className="small" style={{ fontWeight: 700 }}>Раздел</span>
          <div className="chips">{SECTIONS.map((x) => <button key={x.id} type="button" className={'chip' + (section === x.id ? ' on' : '')} onClick={() => setSection(x.id)}>{x.title}</button>)}</div>
        </div>
      )}
      {isRoom && (
        <div className="col">
          <span className="small" style={{ fontWeight: 700 }}>Чья практика</span>
          <div className="chips">
            <button type="button" className={'chip' + (!authorId ? ' on' : '')} onClick={() => setAuthorId(0)}>Анастасия</button>
            {data.authors.map((a) => <button key={a.id} type="button" className={'chip' + (authorId === a.id ? ' on' : '')} onClick={() => setAuthorId(a.id)}>{a.name}</button>)}
            <button type="button" className="chip" onClick={() => setNewAuthor({ name: '', role: '' })}>+ Новый автор</button>
          </div>
          {newAuthor && (
            <div className="card col" style={{ gap: 8 }}>
              <input className="field" placeholder="Имя, например Мария" value={newAuthor.name} onChange={(e) => setNewAuthor({ ...newAuthor, name: e.target.value })} />
              <input className="field" placeholder="Кто это, например преподаватель йоги" value={newAuthor.role} onChange={(e) => setNewAuthor({ ...newAuthor, role: e.target.value })} />
              <div className="row"><button type="button" className="btn ink small" onClick={addAuthor}>Добавить автора</button><button type="button" className="btn ghost small" onClick={() => setNewAuthor(null)}>Отмена</button></div>
            </div>
          )}
        </div>
      )}
      <label className="col"><span className="small" style={{ fontWeight: 700 }}>Название</span>
        <input className="field" value={title} placeholder="Например, медитация на отпускание" onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="col"><span className="small" style={{ fontWeight: 700 }}>Пара слов о практике (можно пусто)</span>
        <textarea className="field" value={about} onChange={(e) => setAbout(e.target.value)} />
      </label>
      {isRoom && (
        <label className="col"><span className="small" style={{ fontWeight: 700 }}>Текст практики (для текстовой практики; можно вместе с аудио)</span>
          <textarea className="field" style={{ minHeight: 160 }} value={body} placeholder="Вставь сюда текст практики целиком" onChange={(e) => setBody(e.target.value)} />
        </label>
      )}
      <div className="col">
        <span className="small" style={{ fontWeight: 700 }}>Аудио {med.hasAudio ? `· сейчас ${med.dur}` : med.audio ? '· сейчас файл больше 20 МБ' : '· пока нет'}</span>
        {data.uploads.length === 0 && <span className="small">Пришли файл боту в личку, и он появится здесь.</span>}
        {data.uploads.map((u) => (
          <button key={u.id} type="button" className="list-item" aria-pressed={uploadId === u.id} disabled={u.tooBig} onClick={() => setUploadId(uploadId === u.id ? 0 : u.id)}
            style={{ padding: 10, borderColor: uploadId === u.id ? 'var(--accent)' : undefined, boxShadow: uploadId === u.id ? '0 0 0 2px var(--accent)' : undefined }}>
            <span style={{ flex: 'none', width: 36, height: 36, borderRadius: 10, background: '#F6E1D2', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="music" size={18} /></span>
            <span className="grow"><b style={{ fontSize: 14 }}>{u.name}</b><span className="small">{u.tooBig ? 'больше 20 МБ, сожми и пришли снова' : u.dur}</span></span>
            {uploadId === u.id && <Icon name="check" />}
          </button>
        ))}
      </div>
      <div className="col">
        <span className="small" style={{ fontWeight: 700 }}>Картинка комнаты</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
          {data.scenes.map((id) => (
            <button key={id} type="button" aria-pressed={scene === id} aria-label={SCENE_NAMES[id]} onClick={() => setScene(id)}
              style={{ padding: 0, height: 66, borderRadius: 14, overflow: 'hidden', border: scene === id ? '3px solid var(--accent)' : '3px solid transparent', background: 'none' }}>
              <Scene id={id} style={{ width: '100%', height: '100%' }} />
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="btn ink" disabled={busy || !title.trim()} onClick={save}>{med.id ? 'Сохранить' : 'Сохранить и показать людям'}</button>
      <p className="small">Медитация сразу появится в приложении. Люди смогут выбрать срок и пройти круг, как с твоими.</p>
    </>
  );
}

interface RewardsData {
  counts: Record<number, number>;
  candle: { name: string; dur: string } | null;
  bonus: { id: string; title: string; ready: boolean; dur: string } | null;
  secret: { id: string; title: string; ready: boolean; dur: string } | null;
  questions: { id: number; text: string; at: number; name: string }[];
}

function RewardsPart({ ctx }: { ctx: Ctx }) {
  const [d, setD] = useState<RewardsData | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const load = () => {
    api<RewardsData>('/api/admin/rewards').then(setD).catch((e) => ctx.flash(e.message));
    api<MedsData>('/api/admin/meds').then((x) => setUploads(x.uploads)).catch(() => {});
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="center"><div className="spinner" /></div>;

  const put = async (slot: string, uploadId: number) => {
    const ok = await ctx.run(api('/api/admin/rewards/file', { body: { slot, uploadId } }));
    if (ok) { ctx.flash('Файл на месте'); setPick(null); load(); api<State>('/api/state').then(ctx.setSt).catch(() => {}); }
  };
  const answer = async (id: number) => {
    const ok = await ctx.run(api(`/api/admin/questions/${id}/answer`, { body: { text: answers[id] || '' } }));
    if (ok) { ctx.flash('Ответ ушёл в бот'); load(); }
  };

  const rows = [
    { p: 7, name: 'Свеча', what: 'Аудио-послание от тебя', slot: 'candle', file: d.candle ? `${d.candle.name} · ${d.candle.dur}` : '' },
    { p: 10, name: 'Лампа', what: 'Бонусная медитация', slot: 'bonus', file: d.bonus?.ready ? `аудио · ${d.bonus.dur}` : '' },
    { p: 14, name: 'Ключ', what: 'Тайная 12-я комната', slot: 'secret', file: d.secret?.ready ? `аудио · ${d.secret.dur}` : '' },
    { p: 21, name: 'Рассвет', what: 'Вопрос тебе вне очереди и ключ', slot: '', file: '' }
  ];
  return (
    <>
      {rows.map((r) => (
        <section key={r.p} className="card col" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 12 }}>
            <span style={{ flex: 'none', width: 44, height: 44, borderRadius: 14, background: 'var(--accent)', color: '#FFFFFF', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{r.p}</span>
            <span className="grow"><b>«{r.name}»</b><span className="small">{r.what}</span></span>
            <span className="small" style={{ textAlign: 'right' }}><b style={{ display: 'block', fontSize: 18, color: 'var(--ink)' }}>{d.counts[r.p] || 0}</b>получили</span>
          </div>
          {r.slot && (
            <div className="row" style={{ justifyContent: 'space-between', padding: '8px 10px', borderRadius: 12, background: '#F6F0EA' }}>
              <span className="small" style={{ color: r.file ? 'var(--ink)' : '#9A3B1A' }}>{r.file || 'файла пока нет'}</span>
              <button type="button" className="btn line small" style={{ height: 32 }} onClick={() => setPick(pick === r.slot ? null : r.slot)}>{r.file ? 'Заменить' : 'Добавить'}</button>
            </div>
          )}
          {pick === r.slot && r.slot && (
            <div className="col" style={{ gap: 6 }}>
              {uploads.length === 0 && <span className="small">Пришли аудио боту в личку, и оно появится здесь.</span>}
              {uploads.filter((u) => !u.tooBig).map((u) => (
                <button key={u.id} type="button" className="btn line small" style={{ justifyContent: 'flex-start' }} onClick={() => put(r.slot, u.id)}><Icon name="music" size={16} />{u.name} · {u.dur}</button>
              ))}
            </div>
          )}
        </section>
      ))}
      <div className="row" style={{ justifyContent: 'space-between', padding: '4px 2px 0' }}>
        <b style={{ fontSize: 17 }}>Вопросы за «Рассвет»</b>
        {d.questions.length > 0 && <span className="small" style={{ color: 'var(--accent-ink)', fontWeight: 700 }}>ждут ответа: {d.questions.length}</span>}
      </div>
      {d.questions.length === 0 && <div className="card sub">Все вопросы отвечены</div>}
      {d.questions.map((q) => (
        <section key={q.id} className="card col" style={{ gap: 8 }}>
          <b style={{ fontSize: 14 }}>{q.name}</b>
          <p style={{ fontSize: 15 }}>{q.text}</p>
          <textarea className="field" style={{ minHeight: 70 }} placeholder="Ответ текстом" value={answers[q.id] || ''} onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })} />
          <button type="button" className="btn main small" disabled={!(answers[q.id] || '').trim()} onClick={() => answer(q.id)}>Ответить</button>
          <span className="small">Голосом удобнее в боте: ответь на сообщение с этим вопросом.</span>
        </section>
      ))}
    </>
  );
}

interface FeedPost { id: number; userId: number; name: string; room: string; feel: string; text: string; hearts: number; flags: number }

function FeedPart({ ctx }: { ctx: Ctx }) {
  const [d, setD] = useState<{ reports: FeedPost[]; posts: FeedPost[] } | null>(null);
  const load = () => api<{ reports: FeedPost[]; posts: FeedPost[] }>('/api/admin/feed').then(setD).catch((e) => ctx.flash(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return <div className="center"><div className="spinner" /></div>;
  const act = async (p: FeedPost, what: 'hide' | 'keep' | 'block') => {
    if (what === 'block' && !(await confirm(`Скрыть отклик и запретить ${p.name} писать в комнатах?`))) return;
    const ok = await ctx.run(api(`/api/admin/posts/${p.id}/${what}`, { body: {} }));
    if (ok) { ctx.flash(what === 'keep' ? 'Отклик оставлен' : what === 'block' ? 'Скрыто, автор больше не пишет' : 'Отклик скрыт'); load(); }
  };
  return (
    <>
      <b style={{ fontSize: 17, padding: '2px 2px 0' }}>Жалобы</b>
      {d.reports.length === 0 && <div className="card sub">Жалоб нет. Тихо и спокойно</div>}
      {d.reports.map((p) => (
        <section key={p.id} className="card col" style={{ gap: 8, background: '#FFF6F1', borderColor: '#F0C9B4' }}>
          <div className="row small" style={{ justifyContent: 'space-between', color: '#9A3B1A', fontWeight: 700 }}><span>{p.name} · {p.room}</span><span>жалоб: {p.flags}</span></div>
          <p>{[p.feel, p.text].filter(Boolean).join(' · ')}</p>
          <div className="row">
            <button type="button" className="btn ink small" style={{ flex: 1 }} onClick={() => act(p, 'block')}>Скрыть и запретить писать</button>
            <button type="button" className="btn line small" style={{ flex: 1 }} onClick={() => act(p, 'keep')}>Всё в порядке</button>
          </div>
        </section>
      ))}
      <b style={{ fontSize: 17, padding: '4px 2px 0' }}>Последние отклики</b>
      {d.posts.length === 0 && <div className="card sub">Пока никто ничего не написал.</div>}
      {d.posts.map((p) => (
        <section key={p.id} className="card col" style={{ gap: 6, padding: '12px 14px' }}>
          <div className="row" style={{ gap: 8 }}><Avatar name={p.name} color="#8C6A4E" /><b style={{ fontSize: 14 }}>{p.name}</b><span className="small">{p.room}</span></div>
          <p style={{ fontSize: 14 }}>{[p.feel, p.text].filter(Boolean).join(' · ')}</p>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="small" style={{ fontWeight: 700, color: 'var(--accent-ink)' }}>♥ {p.hearts}</span>
            <button type="button" className="btn ghost small" style={{ height: 30, color: 'var(--mute)' }} onClick={() => act(p, 'hide')}>Скрыть</button>
          </div>
        </section>
      ))}
    </>
  );
}
