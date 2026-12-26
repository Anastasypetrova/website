import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { api, type Material, type Me } from '../api';
import { haptic, openLink, recall, remember } from '../tg';
import { YouTube } from '../youtube';
import { ArtTile, Icon, Loading } from '../ui';
import { usePlayer } from '../player';

export const SECTIONS = [
  { id: 'podcast', label: 'Подкасты', desc: 'Слушать в дороге, на прогулке, в зале', tile: '#D7E6CF' },
  { id: 'live', label: 'Эфиры', desc: 'Длинные записи эфиров', tile: '#F2C6B4' },
  { id: 'practice', label: 'Практики', desc: 'Делаем вместе: EMDR, массаж, тренировки', tile: '#E0D8F0' },
  { id: 'film', label: 'Фильмы', desc: 'Что посмотреть про тело', tile: '#D8DCE2' }
];
const secOf = (id: string) => SECTIONS.find((s) => s.id === id) || { id: 'text', label: 'Пост', desc: '', tile: '#E6E1D3' };

let cache: Material[] | null = null;

type View = { kind: 'start' } | { kind: 'section'; id: string } | { kind: 'tag'; tag: string } | { kind: 'saved' } | { kind: 'item'; id: number; from: View };

/** The library list, shared between screens (loaded once, refreshed on open). */
export function useLibrary(ctx: Ctx) {
  const [items, setItems] = useState<Material[] | null>(cache);
  useEffect(() => {
    ctx.run(api<Material[]>('/api/library')).then((r) => {
      if (r) {
        cache = r;
        setItems(r);
      }
    });
  }, []);
  return items;
}

export function Library({ ctx, onOpened, openId }: { ctx: Ctx; onOpened?: () => void; openId?: number }) {
  const [items, setItems] = useState<Material[] | null>(cache);
  const [view, setView] = useState<View>(() => openId ? { kind: 'item', id: openId, from: { kind: 'start' } } : recall<View>('lib-view') || { kind: 'start' });
  useEffect(() => remember('lib-view', view), [view]);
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
  useEffect(() => {
    if (openId) onOpened?.();
  }, []);

  const tags = useMemo(() => {
    const count = new Map<string, number>();
    items?.forEach((m) => m.tags.forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    return [...count.entries()].filter(([t]) => t !== 'эфиры' && t !== 'фильмы').sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [items]);

  const found = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/^#/, '');
    if (s.length < 2 || !items) return null;
    return items.filter((m) => matches(m, s));
  }, [q, items]);
  // search inside a section, topic or saved list
  const [sq, setSq] = useState('');
  useEffect(() => setSq(''), [view]);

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
    return <Item ctx={ctx} m={m} list={items.filter((i) => i.sec === m.sec)} onBack={() => setView(view.from)} />;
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
      title = 'Избранное';
      desc = 'Всё, что ты отметила сердечком';
      const byId = new Map(items.map((m) => [m.id, m]));
      list = ctx.me.saved.map((id) => byId.get(id)).filter((m): m is Material => !!m);
    }
    const inner = [...new Set(list.flatMap((m) => m.tags))].filter((t) => view.kind !== 'tag' || t !== view.tag);
    const s = sq.trim().toLowerCase().replace(/^#/, '');
    const shown = s ? list.filter((m) => matches(m, s)) : list;
    return (
      <>
        <div>
          {back}
          <h1>{title}</h1>
          {desc && <p className="sub">{desc}</p>}
        </div>
        {list.length > 3 && <SearchBox value={sq} onChange={setSq} placeholder={`Найти в «${title}»: название или #тема`} />}
        {list.length > 3 && inner.length > 1 && (
          <div className="chips">
            {inner.map((t) => <button key={t} className={'chip' + (s === t ? ' on' : '')} onClick={() => setSq(s === t ? '' : '#' + t)}>#{t}</button>)}
          </div>
        )}
        <PlayAll list={shown} />
        <section className="col">
          {list.length === 0 && (view.kind === 'saved'
            ? <div className="card" style={{ textAlign: 'center', alignItems: 'center' }}><Icon name="heart" size={28} color="var(--accent-text)" /><span className="b">Здесь пока пусто</span><span className="small muted">Нажимай ♡ у подкаста, практики или видео, и они соберутся здесь.</span></div>
            : <p className="muted">Здесь пока пусто.</p>)}
          {list.length > 0 && shown.length === 0 && <p className="muted" style={{ margin: 0 }}>Ничего не нашлось.</p>}
          {shown.map((m) => <Row key={m.id} ctx={ctx} m={m} list={shown} onOpen={() => open(m)} />)}
        </section>
      </>
    );
  }

  const start = items.filter((m) => m.pinned);

  return (
    <>
      <div>
        <h1>Библиотека</h1>
        <p className="sub">Всё из канала, разложено по полочкам</p>
      </div>

      <SearchBox value={q} onChange={setQ} placeholder="Найти: название или #тема" />

      {found ? (
        <section className="col">
          <h2 className="label">Нашлось: {found.length}</h2>
          {found.length === 0 && <p className="muted" style={{ margin: 0 }}>Ничего не нашлось. Анастасия увидит, что ты это искала, и, может, запишет об этом.</p>}
          <PlayAll list={found} />
          {found.map((m) => <Row key={m.id} ctx={ctx} m={m} list={found} onOpen={() => open(m)} />)}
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
              <PlayAll list={start} />
              {start.map((m) => <Row key={m.id} ctx={ctx} m={m} list={start} onOpen={() => open(m)} />)}
            </section>
          )}

          <section className="col">
            <h2 className="label">Темы</h2>
            <div className="chips wrap">
              {tags.map((t) => <button key={t} className="chip" onClick={() => setView({ kind: 'tag', tag: t })}>#{t}</button>)}
            </div>
          </section>

        </>
      )}
    </>
  );
}

/** Search by title and hashtags. "#тело" and "тело" both work. */
function matches(m: Material, s: string) {
  return m.title.toLowerCase().includes(s) || m.tags.some((t) => t.includes(s));
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="row" style={{ background: 'var(--surface)', borderRadius: 14, padding: '0 14px', minHeight: 48, gap: 10 }}>
      <Icon name="search" size={18} color="var(--muted)" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Поиск"
        style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none', fontSize: 15, minHeight: 46 }} />
      {value && <button className="link-btn" onClick={() => onChange('')} aria-label="Очистить"><Icon name="close" size={16} /></button>}
    </label>
  );
}

export function PlayAll({ list }: { list: Material[] }) {
  const player = usePlayer();
  const playable = list.filter((m) => m.playable && m.kind === 'audio');
  const audioOnly = list.filter((m) => m.kind === 'audio');
  if (!playable.length) {
    return audioOnly.length ? <p className="small muted" style={{ margin: 0 }}>Эти подкасты пока слушаются в канале. Скоро они будут играть прямо здесь.</p> : null;
  }
  const n = playable.length;
  return (
    <button className="btn" onClick={() => player.playList(list.filter((m) => m.kind === 'audio'))}>
      <Icon name="play" size={18} /> Слушать все · {n}
    </button>
  );
}

/** Add to or remove from the person's favourites. */
async function toggleFav(ctx: Ctx, m: Material) {
  const was = ctx.me.saved.includes(m.id);
  const me = await ctx.run(api<Me>(`/api/saved/${m.id}`, { method: 'POST' }));
  if (me) {
    ctx.setMe(me);
    haptic(was ? 'light' : 'success');
    ctx.toast(was ? 'Убрала из избранного' : 'Добавила в избранное ♡');
  }
}

function FavButton({ ctx, m, size = 44 }: { ctx: Ctx; m: Material; size?: number }) {
  const on = ctx.me.saved.includes(m.id);
  return (
    <button onClick={() => toggleFav(ctx, m)} aria-pressed={on} aria-label={on ? `Убрать из избранного: ${m.title}` : `В избранное: ${m.title}`}
      style={{ flex: 'none', width: size, height: size, border: 'none', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', color: on ? 'var(--accent-text)' : 'var(--muted)' }}>
      <Icon name="heart" size={20} style={{ fill: on ? 'currentColor' : 'none' }} />
    </button>
  );
}

export function Row({ ctx, m, list, onOpen }: { ctx: Ctx; m: Material; list: Material[]; onOpen: () => void }) {
  const s = secOf(m.sec);
  const player = usePlayer();
  const isCur = player.current?.id === m.id;
  return (
    <div className="list-btn" style={{ padding: 0, gap: 0 }}>
      <button onClick={onOpen} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0 12px 14px', minHeight: 64, border: 'none', background: 'transparent', textAlign: 'left' }}>
        <ArtTile art={m.sec} tile={s.tile} size={44} img={32} radius={12} />
        <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <div style={{ fontSize: 15, fontWeight: isCur ? 500 : 400, color: isCur ? 'var(--accent-text)' : undefined }}>{m.title}</div>
          <div className="tiny muted">{s.label}{m.dur ? ' · ' + m.dur : ''}{m.kind === 'video' ? ' · видео' : ''}{!m.playable && m.kind !== 'text' ? ' · пока в канале' : ''}</div>
        </div>
      </button>
      <FavButton ctx={ctx} m={m} />
      {m.playable && m.kind === 'audio' ? (
        <button className="round-btn" style={{ margin: '0 10px 0 0', flex: 'none', width: 44, height: 44, border: 'none', background: isCur && player.playing ? 'var(--accent)' : 'var(--surface2)', color: isCur && player.playing ? '#16111E' : 'var(--text)' }}
          onClick={() => (isCur ? player.toggle() : player.playList(list.filter((x) => x.kind === 'audio'), m.id))} aria-label={isCur && player.playing ? 'Пауза' : `Слушать: ${m.title}`}>
          <Icon name={isCur && player.playing ? 'pause' : 'play'} size={18} />
        </button>
      ) : (
        <span style={{ padding: '0 14px 0 2px', display: 'flex' }}><Icon name="right" size={18} color="var(--muted)" /></span>
      )}
    </div>
  );
}

function Item({ ctx, m, list, onBack }: { ctx: Ctx; m: Material; list: Material[]; onBack: () => void }) {
  const s = secOf(m.sec);
  const saved = ctx.me.saved.includes(m.id);
  const player = usePlayer();
  const isCur = player.current?.id === m.id;


  function openInChannel() {
    api(`/api/plays/${m.id}`, { method: 'POST', body: { finished: false } }).catch(() => {});
    openLink(m.url);
  }

  return (
    <>
      <button className="link-btn row" style={{ fontSize: 15, gap: 4, alignSelf: 'flex-start', minHeight: 44 }} onClick={onBack}>
        <Icon name="back" size={18} /> Назад
      </button>
      {m.youtube ? (
        <YouTube id={m.youtube} title={m.title} onStart={() => api(`/api/plays/${m.id}`, { method: 'POST', body: { finished: false } }).catch(() => {})} />
      ) : m.kind === 'video' && m.playable ? (
        <video controls playsInline preload="metadata" src={`/api/media/${m.id}?t=${encodeURIComponent(ctx.session.mediaToken)}`}
          onPlay={() => { player.current && player.playing && player.toggle(); api(`/api/plays/${m.id}`, { method: 'POST', body: { finished: false } }).catch(() => {}); }}
          onEnded={() => api(`/api/plays/${m.id}`, { method: 'POST', body: { finished: true } }).catch(() => {})}
          style={{ width: '100%', maxHeight: 420, borderRadius: 22, background: '#000' }} />
      ) : (
        <div style={{ background: s.tile, borderRadius: 28, minHeight: 180, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={`/art/icons/${m.sec === 'text' ? 'text' : m.sec}.svg`} width={120} height={120} alt="" />
        </div>
      )}
      <div className="col" style={{ gap: 8 }}>
        <div className="small muted">{s.label}{m.dur ? ' · ' + m.dur : ''}</div>
        <h1 style={{ fontSize: 28 }}>{m.title}</h1>
        {m.text && <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5, color: 'var(--body)' }}>{m.text}</p>}
        {m.tags.length > 0 && <div className="chips wrap" style={{ marginTop: 4 }}>{m.tags.map((t) => <span key={t} className="pill" style={{ fontWeight: 400 }}>#{t}</span>)}</div>}
      </div>

      <div className="col">
        {m.playable && m.kind === 'audio' && (
          <button className="btn" onClick={() => (isCur ? player.toggle() : player.playList(list, m.id))}>
            <Icon name={isCur && player.playing ? 'pause' : 'play'} size={18} />
            {isCur && player.playing ? 'Пауза' : 'Слушать'}
          </button>
        )}
        {m.playable ? null : (
          <p className="small muted" style={{ margin: 0 }}>Этот файл пока слишком большой для приложения, скоро он будет играть здесь.</p>
        )}
        {!m.playable && (
          <button className="btn" onClick={openInChannel}>
            <Icon name="external" size={18} />
            {m.kind === 'audio' ? 'Открыть в канале' : m.kind === 'video' ? 'Смотреть в канале' : 'Читать в канале'}
          </button>
        )}
        <button className="btn ghost" onClick={() => toggleFav(ctx, m)} aria-pressed={saved} style={saved ? { color: 'var(--accent-text)', borderColor: 'var(--accent)' } : undefined}>
          <Icon name="heart" size={18} style={{ fill: saved ? 'currentColor' : 'none' }} />
          {saved ? 'В избранном' : 'В избранное'}
        </button>
      </div>
    </>
  );
}
