import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../App';
import { api, type Material, type Me } from '../api';
import { openLink } from '../tg';
import { ArtTile, Icon, Loading } from '../ui';

export const SECTIONS = [
  { id: 'podcast', label: 'Подкасты', desc: 'Слушать в дороге, на прогулке, в зале', tile: '#D7E6CF' },
  { id: 'live', label: 'Эфиры', desc: 'Длинные записи эфиров', tile: '#F2C6B4' },
  { id: 'practice', label: 'Практики', desc: 'Делаем вместе: EMDR, массаж, тренировки', tile: '#E0D8F0' },
  { id: 'film', label: 'Фильмы', desc: 'Что посмотреть про тело', tile: '#D8DCE2' }
];
const secOf = (id: string) => SECTIONS.find((s) => s.id === id) || { id: 'text', label: 'Пост', desc: '', tile: '#E6E1D3' };

let cache: Material[] | null = null;

type View = { kind: 'start' } | { kind: 'section'; id: string } | { kind: 'tag'; tag: string } | { kind: 'saved' } | { kind: 'item'; id: number; from: View };

export function Library({ ctx }: { ctx: Ctx }) {
  const [items, setItems] = useState<Material[] | null>(cache);
  const [view, setView] = useState<View>({ kind: 'start' });
  const [q, setQ] = useState('');

  useEffect(() => {
    ctx.run(api<Material[]>('/api/library')).then((r) => {
      if (r) {
        cache = r;
        setItems(r);
      }
    });
  }, []);

  useEffect(() => {
    document.querySelector('.scroll')?.scrollTo(0, 0);
  }, [view]);

  const tags = useMemo(() => {
    const count = new Map<string, number>();
    items?.forEach((m) => m.tags.forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    return [...count.entries()].filter(([t]) => t !== 'эфиры' && t !== 'фильмы').sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [items]);

  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2 || !items) return null;
    return items.filter((m) => (m.title + ' ' + m.text + ' ' + m.tags.join(' ')).toLowerCase().includes(s));
  }, [q, items]);

  // Remember what people looked for and did not find: Anastasia sees it in the admin.
  useEffect(() => {
    if (!found || found.length) return;
    const t = setTimeout(() => api('/api/search-miss', { method: 'POST', body: { q } }).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [found, q]);

  if (!items) return <Loading />;

  const open = (m: Material) => setView({ kind: 'item', id: m.id, from: view });

  if (view.kind === 'item') {
    const m = items.find((i) => i.id === view.id);
    if (!m) return null;
    return <Item ctx={ctx} m={m} onBack={() => setView(view.from)} />;
  }

  const back = (
    <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={() => setView({ kind: 'start' })}>
      <Icon name="back" size={18} /> Библиотека
    </button>
  );

  if (view.kind !== 'start') {
    let title = '', desc = '', list: Material[] = [];
    if (view.kind === 'section') {
      const s = secOf(view.id);
      title = s.label;
      desc = s.desc;
      list = items.filter((m) => m.sec === view.id);
    } else if (view.kind === 'tag') {
      title = '#' + view.tag;
      list = items.filter((m) => m.tags.includes(view.tag));
    } else {
      title = 'Сохранённое';
      desc = 'То, что ты отметила закладкой';
      list = items.filter((m) => ctx.me.saved.includes(m.id));
    }
    return (
      <>
        <div>
          {back}
          <h1>{title}</h1>
          {desc && <p className="sub">{desc}</p>}
        </div>
        <section className="col">
          {list.length === 0 && <p className="muted">Здесь пока пусто.</p>}
          {list.map((m) => <Row key={m.id} m={m} onOpen={() => open(m)} />)}
        </section>
      </>
    );
  }

  const start = items.filter((m) => m.pinned);
  const savedN = ctx.me.saved.length;

  return (
    <>
      <div>
        <h1>Библиотека</h1>
        <p className="sub">Всё из канала, разложено по полочкам</p>
      </div>

      <label className="row" style={{ background: 'var(--surface)', borderRadius: 14, padding: '0 14px', minHeight: 48, gap: 10 }}>
        <Icon name="search" size={18} color="var(--muted)" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Найти: сон, шея, коллаген…" aria-label="Поиск по библиотеке"
          style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 15, minHeight: 46 }} />
        {q && <button className="link-btn" onClick={() => setQ('')} aria-label="Очистить"><Icon name="close" size={16} /></button>}
      </label>

      {found ? (
        <section className="col">
          <h2 className="label">Нашлось: {found.length}</h2>
          {found.length === 0 && <p className="muted" style={{ margin: 0 }}>Ничего не нашлось. Анастасия увидит, что ты это искала, и, может, запишет об этом.</p>}
          {found.map((m) => <Row key={m.id} m={m} onOpen={() => open(m)} />)}
        </section>
      ) : (
        <>
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: 10 }}>
            {SECTIONS.map((s) => {
              const n = items.filter((m) => m.sec === s.id).length;
              return (
                <button key={s.id} onClick={() => setView({ kind: 'section', id: s.id })}
                  style={{ border: 'none', borderRadius: 22, background: s.tile, color: '#24302A', padding: 14, minHeight: 132, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'space-between', textAlign: 'left' }}>
                  <img src={`/art/icons/${s.id}.svg`} width={56} height={56} alt="" />
                  <div>
                    <div style={{ fontSize: 17, fontWeight: 500 }}>{s.label}</div>
                    <div style={{ fontSize: 12, opacity: 0.7 }}>{n} {n === 1 ? 'запись' : n < 5 && n > 1 ? 'записи' : 'записей'}</div>
                  </div>
                </button>
              );
            })}
          </section>

          {start.length > 0 && (
            <section className="col">
              <h2 className="label">Начни здесь</h2>
              {start.map((m) => <Row key={m.id} m={m} onOpen={() => open(m)} />)}
            </section>
          )}

          <section className="col">
            <h2 className="label">Темы</h2>
            <div className="chips wrap">
              {tags.map((t) => <button key={t} className="chip" onClick={() => setView({ kind: 'tag', tag: t })}>#{t}</button>)}
            </div>
          </section>

          {savedN > 0 && (
            <button className="list-btn" onClick={() => setView({ kind: 'saved' })}>
              <Icon name="bookmark" />
              <span style={{ flex: 1 }}>Сохранённое · {savedN}</span>
              <Icon name="right" />
            </button>
          )}
        </>
      )}
    </>
  );
}

function Row({ m, onOpen }: { m: Material; onOpen: () => void }) {
  const s = secOf(m.sec);
  return (
    <button className="list-btn" onClick={onOpen}>
      <ArtTile art={m.sec} tile={s.tile} size={44} img={32} radius={12} />
      <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <div style={{ fontSize: 15, fontWeight: 400 }}>{m.title}</div>
        <div className="tiny muted">{s.label}{m.dur ? ' · ' + m.dur : ''}{m.playable ? ' · слушать здесь' : ''}</div>
      </div>
      <Icon name="right" size={18} color="var(--muted)" />
    </button>
  );
}

function Item({ ctx, m, onBack }: { ctx: Ctx; m: Material; onBack: () => void }) {
  const s = secOf(m.sec);
  const saved = ctx.me.saved.includes(m.id);
  const audio = useRef<HTMLAudioElement>(null);
  const reported = useRef(false);

  async function toggleSave() {
    const me = await ctx.run(api<Me>(`/api/saved/${m.id}`, { method: 'POST' }));
    if (me) ctx.setMe(me);
  }

  function opened() {
    if (reported.current) return;
    reported.current = true;
    api(`/api/plays/${m.id}`, { method: 'POST', body: { finished: false } }).catch(() => {});
  }

  async function finished() {
    const r = await api<{ earned: number; me: Me | null }>(`/api/plays/${m.id}`, { method: 'POST', body: { finished: true } }).catch(() => null);
    if (r?.me) {
      ctx.setMe(r.me);
      ctx.toast(`Дослушала! +${r.earned} баллов в Энергию`);
    }
  }

  return (
    <>
      <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={onBack}>
        <Icon name="back" size={18} /> Назад
      </button>
      <div style={{ background: s.tile, borderRadius: 28, minHeight: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <img src={`/art/icons/${m.sec === 'text' ? 'text' : m.sec}.svg`} width={120} height={120} alt="" />
      </div>
      <div className="col" style={{ gap: 8 }}>
        <div className="small muted">{s.label}{m.dur ? ' · ' + m.dur : ''}</div>
        <h1 style={{ fontSize: 28 }}>{m.title}</h1>
        {m.text && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5, color: 'var(--body)' }}>{m.text}</p>}
        {m.tags.length > 0 && <div className="chips wrap" style={{ marginTop: 4 }}>{m.tags.map((t) => <span key={t} className="pill" style={{ fontWeight: 400 }}>#{t}</span>)}</div>}
      </div>

      {m.playable && (
        <audio ref={audio} controls preload="none" src={`/api/media/${m.id}?t=${encodeURIComponent(ctx.session.mediaToken)}`}
          onPlay={opened} onEnded={finished} style={{ width: '100%' }} />
      )}

      <div className="col">
        <button className={m.playable ? 'btn ghost' : 'btn'} onClick={() => { opened(); openLink(m.url); }}>
          <Icon name="external" size={18} />
          {m.kind === 'audio' ? 'Слушать в канале' : m.kind === 'video' ? 'Смотреть в канале' : 'Читать в канале'}
        </button>
        <button className="btn ghost" onClick={toggleSave} aria-pressed={saved}>
          <Icon name="bookmark" size={18} style={{ fill: saved ? 'currentColor' : 'none' }} />
          {saved ? 'Сохранено' : 'Сохранить'}
        </button>
      </div>
    </>
  );
}
