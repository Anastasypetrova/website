import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../App';
import { api, plural } from '../api';
import { haptic } from '../tg';
import { Icon, Loading } from '../ui';
import { Sheet } from './Club';

export interface FoodEntry {
  id: number; day: string; at: number; dish: string; kcal: number; protein: number; fat: number; carbs: number;
  items: { name: string; grams: number; kcal: number }[]; comment: string; confidence: string; source: string; edited: boolean;
}
interface Label {
  product: string; fromTable: boolean; per100: Totals; simple: string; flags: { name: string; why: string; level: 'bad' | 'warn' }[];
  good: string; verdict: 'good' | 'sometimes' | 'replace'; swap: string;
}
const VERDICT = {
  good: { text: 'Хороший выбор', color: '#3fb07a' },
  sometimes: { text: 'Можно иногда', color: '#e3b05a' },
  replace: { text: 'Лучше заменить', color: '#e07a5f' }
} as const;
interface Totals { kcal: number; protein: number; fat: number; carbs: number }
interface Diary {
  day: string; today: string; items: FoodEntry[]; total: Totals; week: { day: string; kcal: number }[];
  enabled: boolean; limit: number; left: number;
}

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const shift = (day: string, n: number) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function dayName(day: string, today: string) {
  if (day === today) return 'Сегодня';
  if (day === shift(today, -1)) return 'Вчера';
  const d = new Date(day + 'T00:00:00Z');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
const time = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Shrinks a photo (1024px on the long side by default, more for labels so the text stays readable), as JPEG. */
async function shrink(file: File, maxSide = 1024): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error('Не получилось открыть фото. Попробуй другое'));
      i.src = url;
    });
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const heroBtn = { width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 } as const;

const MACRO_COLORS = { protein: '#6f9fe0', fat: '#f0bc3c', carbs: '#ec8a62' };

function Macros({ t, onHero }: { t: Totals; onHero?: boolean }) {
  const cells: [string, number, string][] = [['Белки', t.protein, MACRO_COLORS.protein], ['Жиры', t.fat, MACRO_COLORS.fat], ['Углеводы', t.carbs, MACRO_COLORS.carbs]];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
      {cells.map(([l, v, c]) => (
        <div key={l} style={{ background: onHero ? 'rgba(255,255,255,.55)' : 'var(--surface2)', borderRadius: 14, padding: '9px 11px' }}>
          <div className="row" style={{ gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: c, flex: 'none' }} />
            <span style={{ fontSize: 12, opacity: onHero ? 0.75 : 1 }} className={onHero ? '' : 'muted'}>{l}</span>
          </div>
          <div style={{ fontSize: 18, fontWeight: 500, marginTop: 2 }}>{v} г</div>
        </div>
      ))}
    </div>
  );
}

/** Icon and colour of a diary entry by how it was counted. */
const SOURCE = {
  photo: { icon: 'camera', bg: '#bfe8b0' },
  text: { icon: 'send', bg: '#cfe0f7' },
  label: { icon: 'search', bg: '#ffd9b8' }
} as const;

/** Bright card that leads to the diary (home screen and the Club page), with today's calories. */
export function FoodBanner({ ctx }: { ctx: Ctx }) {
  const [kcal, setKcal] = useState<number | null>(null);
  useEffect(() => {
    api<{ total: { kcal: number } }>('/api/food').then((d) => setKcal(d.total.kcal)).catch(() => setKcal(0));
  }, []);
  return (
    <button onClick={() => ctx.go('food')} aria-label="Открыть дневник питания"
      style={{ position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 14, width: '100%', padding: 18, border: 'none', borderRadius: 24, textAlign: 'left', color: '#0F2414', background: 'linear-gradient(135deg, #c8f0a8 0%, #7fd47e 50%, #3fb07a 100%)', boxShadow: '0 8px 24px rgba(63,176,122,.35)' }}>
      <div aria-hidden style={{ position: 'absolute', right: -30, top: -30, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255,255,255,.25)' }} />
      <div className="col" style={{ flex: 1, gap: 6, position: 'relative' }}>
        <span style={{ alignSelf: 'flex-start', fontSize: 11, fontWeight: 600, letterSpacing: '.08em', padding: '3px 8px', borderRadius: 999, background: 'rgba(255,255,255,.6)' }}>НОВОЕ</span>
        <span style={{ fontSize: 21, fontWeight: 500, lineHeight: 1.15 }}>Дневник питания</span>
        <span style={{ fontSize: 13, lineHeight: 1.35, opacity: 0.85 }}>Напиши, что было на тарелке, или сфоткай. Посчитаю КБЖУ</span>
        <span style={{ fontSize: 14, fontWeight: 600 }}>{kcal === null ? '\u00a0' : kcal ? `Сегодня: ${kcal} ккал` : 'Сегодня пока пусто'}</span>
      </div>
      <div style={{ position: 'relative', flex: 'none', width: 60, height: 60, borderRadius: '50%', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(0,0,0,.12)' }}>
        <Icon name="camera" size={28} color="#0F2414" />
      </div>
    </button>
  );
}

export function Food({ ctx, onBack }: { ctx: Ctx; onBack: () => void }) {
  const [day, setDay] = useState<string>('');
  const [d, setD] = useState<Diary | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<FoodEntry | null>(null);
  const [fix, setFix] = useState('');
  const [saving, setSaving] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const labelFile = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [label, setLabel] = useState<Label | null>(null);
  const [grams, setGrams] = useState('');

  useEffect(() => {
    let live = true;
    ctx.run(api<Diary>('/api/food' + (day ? `?day=${day}` : ''))).then((r) => { if (live && r) setD(r); });
    return () => { live = false; };
  }, [day]);

  if (!d) return <Loading />;
  const isToday = d.day === d.today;

  async function send(image: string) {
    setBusy(true);
    const r = await ctx.run(api<{ entry: FoodEntry; diary: Diary }>('/api/food', { method: 'POST', body: { image, text: note } }));
    setBusy(false);
    if (!r) return;
    haptic('success');
    setNote('');
    setD(r.diary);
    setOpen(r.entry.id);
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    try {
      await send(await shrink(f));
    } catch (e) {
      ctx.toast((e as Error).message);
    } finally {
      if (file.current) file.current.value = '';
    }
  }

  /** Words and photo need a few words first: say so and put the cursor in the field. */
  function needWords() {
    if (described) return true;
    noteRef.current?.focus();
    ctx.toast('Сначала напиши пару слов, что было на тарелке');
    return false;
  }

  async function onLabel(f: File | undefined) {
    if (!f) return;
    setReading(true);
    try {
      const r = await ctx.run(api<Label>('/api/food/label', { method: 'POST', body: { image: await shrink(f, 1568) } }));
      if (r) { haptic('success'); setGrams(''); setLabel(r); }
    } catch (e) {
      ctx.toast((e as Error).message);
    } finally {
      setReading(false);
      if (labelFile.current) labelFile.current.value = '';
      ctx.run(api<Diary>('/api/food')).then((r) => r && setD(r));
    }
  }

  async function addLabel() {
    if (!label) return;
    const r = await ctx.run(api<Diary>('/api/food/label/add', { method: 'POST', body: { product: label.product, per100: label.per100, grams: Number(grams), note: label.swap } }));
    if (!r) return;
    setD(r);
    setLabel(null);
    ctx.toast('Добавлено в дневник');
  }

  async function save() {
    if (!edit?.id || saving) return;
    setSaving(true);
    const r = await ctx.run(api<Diary>(`/api/food/${edit.id}`, { method: 'PATCH', body: { text: fix } }));
    setSaving(false);
    if (!r) return;
    haptic('success');
    setD(r);
    setEdit(null);
    ctx.toast('Пересчитано');
  }

  async function remove(id: number) {
    const r = await ctx.run(api<Diary>(`/api/food/${id}`, { method: 'DELETE' }));
    if (!r) return;
    setD(r);
    setOpen(null);
    ctx.toast('Убрано из дневника');
  }

  const max = Math.max(1, ...d.week.map((w) => w.kcal));
  const described = note.trim().length >= 3;

  return (
    <>
      <div className="between" style={{ marginTop: -4 }}>
        <button className="link-btn row" style={{ fontSize: 15, gap: 4, minHeight: 44 }} onClick={onBack}>
          <Icon name="back" size={18} /> Назад
        </button>
        {d.enabled && isToday && <span className="pill" style={{ alignSelf: 'center' }}>Подсчётов: {d.left} из {d.limit}</span>}
      </div>
      <h1 style={{ marginTop: -6 }}>Дневник питания</h1>

      <section style={{ position: 'relative', overflow: 'hidden', borderRadius: 28, padding: 18, color: '#0F2414', display: 'flex', flexDirection: 'column', gap: 14,
        background: 'linear-gradient(150deg, #d6f5bd 0%, #8fdc88 45%, #46b47c 100%)', boxShadow: '0 10px 28px rgba(63,176,122,.3)' }}>
        <div aria-hidden style={{ position: 'absolute', right: -40, top: -40, width: 150, height: 150, borderRadius: '50%', background: 'rgba(255,255,255,.22)' }} />
        <div className="between" style={{ position: 'relative' }}>
          <button onClick={() => setDay(shift(d.day, -1))} aria-label="Предыдущий день" style={heroBtn}><Icon name="back" size={18} color="#0F2414" /></button>
          <div style={{ fontSize: 17, fontWeight: 600 }}>{dayName(d.day, d.today)}</div>
          <button onClick={() => setDay(shift(d.day, 1))} disabled={isToday} aria-label="Следующий день" style={{ ...heroBtn, opacity: isToday ? 0.35 : 1 }}><Icon name="right" size={18} color="#0F2414" /></button>
        </div>
        <div style={{ position: 'relative' }}>
          <div className="row" style={{ alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 52, lineHeight: 1, fontWeight: 500 }}>{d.total.kcal}</span>
            <span style={{ fontSize: 16 }}>ккал</span>
          </div>
          <div style={{ fontSize: 13, opacity: 0.75, marginTop: 4 }}>
            {d.items.length ? `${d.items.length} ${plural(d.items.length, 'приём', 'приёма', 'приёмов')} пищи` : 'Пока ничего не записано'}
          </div>
        </div>
        <Macros t={d.total} onHero />
        <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 60, position: 'relative' }} aria-label="Калории за неделю">
          {d.week.map((w) => {
            const wd = WD[new Date(w.day + 'T00:00:00Z').getUTCDay()];
            const on = w.day === d.day;
            return (
              <button key={w.day} onClick={() => setDay(w.day)} aria-label={`${dayName(w.day, d.today)}: ${w.kcal} ккал`}
                style={{ flex: 1, height: '100%', border: 'none', background: 'transparent', padding: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 4, color: '#0F2414' }}>
                <div style={{ width: '100%', maxWidth: 26, height: `${Math.max(5, (w.kcal / max) * 40)}px`, borderRadius: 7, background: on ? '#0F2414' : w.kcal ? 'rgba(255,255,255,.85)' : 'rgba(255,255,255,.4)' }} />
                <span style={{ fontSize: 11, fontWeight: on ? 700 : 400, opacity: on ? 1 : 0.7 }}>{wd}</span>
              </button>
            );
          })}
        </div>
      </section>

      {isToday && (
        <section className="card" style={{ gap: 12 }}>
          {busy || reading ? (
            <div className="row" style={{ gap: 14, minHeight: 64 }}>
              <div className="spinner" />
              <div className="col" style={{ gap: 2 }}>
                <span className="b">{reading ? 'Читаю этикетку…' : 'Считаю калории…'}</span>
                <span className="tiny muted">Обычно 5–15 секунд</span>
              </div>
            </div>
          ) : d.enabled ? (
            <>
              <h2 style={{ fontSize: 19 }}>Что было на тарелке?</h2>
              <input ref={noteRef} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300}
                placeholder="Например: гречка с курицей, 200 г" />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
                {([
                  ['send', 'По словам', '#cfe0f7', () => needWords() && send('')],
                  ['camera', 'С фото', '#bfe8b0', () => needWords() && file.current?.click()],
                  ['search', 'Этикетка', '#ffd9b8', () => labelFile.current?.click()]
                ] as const).map(([icon, title, bg, go]) => (
                  <button key={title} onClick={go} disabled={d.left <= 0}
                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '14px 6px', border: 'none', borderRadius: 18, background: 'var(--surface2)', opacity: d.left <= 0 ? 0.5 : 1 }}>
                    <span style={{ width: 46, height: 46, borderRadius: 15, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={icon} size={22} color="#0F2414" />
                    </span>
                    <span style={{ fontSize: 14, fontWeight: 500 }}>{title}</span>
                  </button>
                ))}
              </div>
              <div className="tiny muted" style={{ lineHeight: 1.45 }}>
                {d.left <= 0 ? 'На сегодня подсчёты закончились. Завтра можно снова'
                  : 'По словам или с фото: напиши пару слов, и я посчитаю КБЖУ. Этикетка: сфоткай состав на упаковке, и я коротко оценю полезность'}
              </div>
            </>
          ) : (
            <div className="col" style={{ gap: 4 }}>
              <span className="b">Автоподсчёт КБЖУ включится совсем скоро</span>
              <span className="small muted">Напиши, что было на тарелке, или сфоткай её, и калории, белки, жиры и углеводы посчитаются сами.</span>
            </div>
          )}
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          <input ref={labelFile} type="file" accept="image/*" hidden onChange={(e) => onLabel(e.target.files?.[0])} />
        </section>
      )}

      <section className="col" style={{ gap: 10 }}>
        {d.items.length > 0 && <h2 className="label">{isToday ? 'Сегодня' : dayName(d.day, d.today)}</h2>}
        {d.items.length === 0 && !isToday && <p className="muted" style={{ margin: 0 }}>В этот день ничего не записано</p>}
        {d.items.map((e) => {
          const ex = open === e.id;
          const src = SOURCE[(e.source in SOURCE ? e.source : 'photo') as keyof typeof SOURCE];
          return (
            <div key={e.id} className="card" style={{ gap: 10, padding: 14 }}>
              <button onClick={() => setOpen(ex ? null : e.id)} aria-expanded={ex}
                style={{ display: 'flex', alignItems: 'center', gap: 12, border: 'none', background: 'transparent', padding: 0, textAlign: 'left', width: '100%' }}>
                <div style={{ width: 44, height: 44, borderRadius: 14, background: src.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
                  <Icon name={src.icon} size={20} color="#0F2414" />
                </div>
                <div className="col" style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{e.dish}</span>
                  <span className="tiny" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span className="muted">{time(e.at)}</span>
                    <span style={{ color: MACRO_COLORS.protein }}>Б {e.protein}</span>
                    <span style={{ color: 'var(--food-ink)' }}>Ж {e.fat}</span>
                    <span style={{ color: MACRO_COLORS.carbs }}>У {e.carbs}</span>
                  </span>
                </div>
                <div style={{ flex: 'none', textAlign: 'right' }}>
                  <div style={{ fontSize: 19, fontWeight: 600 }}>{e.kcal}</div>
                  <div className="tiny muted">ккал</div>
                </div>
              </button>
              {ex && (
                <>
                  {e.items.length > 0 && (
                    <div className="col" style={{ gap: 5, padding: '10px 12px', borderRadius: 14, background: 'var(--surface2)' }}>
                      {e.items.map((i, k) => (
                        <div key={k} className="between small">
                          <span>{i.name} <span className="muted">· {i.grams} г</span></span>
                          <span className="muted" style={{ flex: 'none' }}>{i.kcal} ккал</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {e.comment && <p className="small" style={{ margin: 0, color: 'var(--body)' }}>💚 {e.comment}</p>}
                  <div className="tiny muted">
                    {e.source === 'label' ? 'Посчитано по этикетке' : e.edited ? 'Пересчитано по твоему описанию' : `Примерная оценка ${e.source === 'text' ? 'по описанию' : 'по фото'}${e.confidence === 'low' ? '. Тут я не очень уверена, поправь, если знаешь точнее' : ''}`}
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <button className="btn ghost small" style={{ flex: 1 }} onClick={() => { setEdit(e); setFix(e.items.length ? e.items.map((i) => `${i.name} ${i.grams} г`).join(', ') : e.dish); }}>Поправить</button>
                    <button className="btn danger small" style={{ flex: 1 }} onClick={() => remove(e.id)}>Удалить</button>
                  </div>
                </>
              )}
            </div>
          );
        })}
        <p className="tiny muted" style={{ margin: 0, textAlign: 'center' }}>Оценка примерная, ±20–30%: масло и соусы не всегда видно. Фото не сохраняются, только цифры.</p>
      </section>

      {label && (
        <Sheet title={label.product} onClose={() => setLabel(null)}>
          <div className="row" style={{ gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: VERDICT[label.verdict].color, flex: 'none' }} />
            <span style={{ fontSize: 20, fontWeight: 500 }}>{VERDICT[label.verdict].text}</span>
          </div>
          {label.good && <p className="small" style={{ margin: 0, color: 'var(--body)' }}>👍 {label.good}</p>}
          {label.flags.length > 0 && (
            <div className="col" style={{ gap: 6 }}>
              {label.flags.map((f, i) => (
                <div key={i} className="small" style={{ lineHeight: 1.4 }}>
                  <span style={{ color: f.level === 'bad' ? '#e07a5f' : 'var(--food-ink)', fontWeight: 600 }}>{f.level === 'bad' ? '✕' : '!'} {f.name}</span>
                  <span className="muted">: {f.why}</span>
                </div>
              ))}
            </div>
          )}
          {label.swap && <p className="small" style={{ margin: 0, color: 'var(--body)' }}>💡 {label.swap}</p>}
          <div className="col" style={{ gap: 6 }}>
            <span className="tiny muted">На 100 г: {label.per100.kcal} ккал{label.fromTable ? '' : ' (примерно, таблицу не видно)'}</span>
            <Macros t={label.per100} />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <input className="input" inputMode="numeric" value={grams} onChange={(e) => setGrams(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="Сколько граммов" style={{ flex: 1 }} />
            <button className="btn" onClick={addLabel} disabled={!Number(grams)} style={{ flex: 'none' }}>В дневник</button>
          </div>
          {Number(grams) > 0 && <div className="tiny muted" style={{ marginTop: -6 }}>Это примерно {Math.round(label.per100.kcal * Number(grams) / 100)} ккал</div>}
        </Sheet>
      )}

      {edit && (
        <Sheet title="Поправить" onClose={() => setEdit(null)}>
          <label className="col" style={{ gap: 6 }}>
            <span className="small muted">Опиши точнее, что и сколько было на тарелке, и я пересчитаю КБЖУ</span>
            <textarea className="input" rows={3} value={fix} onChange={(e) => setFix(e.target.value)} maxLength={300}
              placeholder="Например: гречка 150 г, курица 100 г, салат с ложкой масла" style={{ resize: 'none', fontFamily: 'inherit' }} />
          </label>
          <button className="btn" onClick={save} disabled={saving || fix.trim().length < 3 || !d.enabled}>
            {saving ? 'Считаю…' : 'Пересчитать'}
          </button>
        </Sheet>
      )}
    </>
  );
}
