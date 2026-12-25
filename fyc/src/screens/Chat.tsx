import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { api, type ChatMsg, type Entity } from '../api';
import { AVATAR } from '../art';
import { openLink } from '../tg';
import { Icon, Loading } from '../ui';

/* The club's Telegram group, drawn as close to Telegram as the app can: avatars, names in colour, day separators,
   formatting, albums, stickers, files, polls, reactions, replies, forwards and the channel's posts. */

const NAME_COLORS = ['#c84b51', '#d2742a', '#7d6bc4', '#4e9a3a', '#2f9a9c', '#3d84bd', '#cc4f8a'];
const AVATAR_BG = ['#e17076', '#faa774', '#a695e7', '#7bc862', '#6ec9cb', '#65aadd', '#ee7aae'];
const colorOf = (uid: number, list: string[]) => list[Math.abs(uid) % list.length];

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const dayLabel = (ms: number) => {
  const d = new Date(ms), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Сегодня';
  if (d.toDateString() === y.toDateString()) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
};
const sizeLabel = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} МБ` : `${Math.max(1, Math.round(b / 1e3))} КБ`);
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

const SHORT: Record<string, string> = {
  photo: '🖼 Фото', voice: '🎤 Голосовое', video_note: '⚪️ Кружок', video: '🎬 Видео', animation: '🎞 GIF', audio: '🎵 Аудио', sticker: 'Стикер'
};

/** Text with Telegram formatting. Offsets are in UTF-16 units, the same as JavaScript strings. */
function RichText({ text, entities }: { text: string; entities: Entity[] }) {
  if (!entities.length) return <>{linkify(text)}</>;
  const cuts = new Set([0, text.length]);
  for (const e of entities) { cuts.add(e.offset); cuts.add(Math.min(text.length, e.offset + e.length)); }
  const points = [...cuts].sort((a, b) => a - b);
  const out: ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i], to = points[i + 1];
    let node: ReactNode = text.slice(from, to);
    const active = entities.filter((e) => e.offset <= from && e.offset + e.length >= to);
    for (const e of active) node = wrap(e, node, text.slice(e.offset, e.offset + e.length));
    out.push(<Fragment key={from}>{node}</Fragment>);
  }
  return <>{out}</>;
}

function wrap(e: Entity, node: ReactNode, whole: string): ReactNode {
  const link = (href: string) => (
    <a href={href} onClick={(ev) => { ev.preventDefault(); openLink(href); }} style={{ color: 'var(--link, var(--accent-text))', textDecoration: 'underline', textUnderlineOffset: 2 }}>{node}</a>
  );
  switch (e.type) {
    case 'bold': return <b>{node}</b>;
    case 'italic': return <i>{node}</i>;
    case 'underline': return <u>{node}</u>;
    case 'strikethrough': return <s>{node}</s>;
    case 'code': return <code style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.92em', background: 'var(--surface2)', borderRadius: 4, padding: '0 3px' }}>{node}</code>;
    case 'pre': return <pre style={{ margin: '4px 0', fontFamily: 'ui-monospace, monospace', fontSize: 13, background: 'var(--surface2)', borderRadius: 8, padding: 8, whiteSpace: 'pre-wrap' }}>{node}</pre>;
    case 'spoiler': return <span className="spoiler" onClick={(ev) => ev.currentTarget.classList.add('open')}>{node}</span>;
    case 'blockquote':
    case 'expandable_blockquote': return <span className="quote" style={{ display: 'block', margin: '2px 0', opacity: 0.9 }}>{node}</span>;
    case 'text_link': return e.url ? link(e.url) : node;
    case 'url': return link(/^https?:\/\//i.test(whole) ? whole : 'https://' + whole);
    case 'mention': return link('https://t.me/' + whole.replace(/^@/, ''));
    case 'email': return link('mailto:' + whole);
    case 'hashtag':
    case 'cashtag':
    case 'text_mention':
    case 'bot_command': return <span style={{ color: 'var(--accent-text)' }}>{node}</span>;
    default: return node;
  }
}

/** Plain links in posts without entities (rare). */
function linkify(text: string): ReactNode {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((p, i) => (i % 2 ? <a key={i} href={p} onClick={(ev) => { ev.preventDefault(); openLink(p); }} style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}>{p}</a> : p));
}

function Avatar({ m, token, size = 34 }: { m: ChatMsg; token: string; size?: number }) {
  const [bad, setBad] = useState(false);
  const style = { width: size, height: size, borderRadius: '50%', flex: 'none' as const };
  if (m.extra.post) return <img src={AVATAR} alt="" style={{ ...style, objectFit: 'cover' }} />;
  if (m.avatar && !bad) return <img src={`/api/avatar/${m.uid}?t=${encodeURIComponent(token)}`} alt="" onError={() => setBad(true)} style={{ ...style, objectFit: 'cover', background: 'var(--surface2)' }} />;
  return (
    <span aria-hidden style={{ ...style, background: colorOf(m.uid, AVATAR_BG), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.38, fontWeight: 500 }}>
      {initials(m.author)}
    </span>
  );
}

type Item = { first: ChatMsg; parts: ChatMsg[] }; // parts > 1 for an album

export function Chat({ ctx }: { ctx: Ctx }) {
  const { chat, mediaToken, admin } = ctx.session;
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingOld, setLoadingOld] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const keepFromBottom = useRef<number | null>(null);
  const firstLoad = useRef(true);
  const file = (id: number) => `/api/gfile/${id}?t=${encodeURIComponent(mediaToken)}`;
  const inTelegram = (id?: number) => openLink(id && chat.base ? `${chat.base}/${id}` : chat.link || chat.base);
  const scroller = () => document.querySelector('.scroll') as HTMLElement | null;

  async function load() {
    const r = await api<{ items: ChatMsg[]; more: boolean }>('/api/chat').catch(() => null);
    if (!r) return;
    const el = scroller();
    const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 240;
    setMsgs((old) => {
      if (!old) return r.items;
      const map = new Map(old.map((m) => [m.id, m]));
      for (const m of r.items) map.set(m.id, m);
      return [...map.values()].sort((a, b) => a.id - b.id);
    });
    if (firstLoad.current) setMore(r.more);
    if (firstLoad.current || nearBottom) setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 40);
    firstLoad.current = false;
  }

  async function loadOlder() {
    if (!msgs?.length || loadingOld) return;
    setLoadingOld(true);
    const r = await api<{ items: ChatMsg[]; more: boolean }>(`/api/chat?before=${msgs[0].id}`).catch(() => null);
    setLoadingOld(false);
    if (!r) return;
    const el = scroller();
    if (el) keepFromBottom.current = el.scrollHeight - el.scrollTop;
    setMsgs((old) => [...r.items, ...(old || [])]);
    setMore(r.more);
  }

  // stay on the same message after older ones are added above
  useLayoutEffect(() => {
    const el = scroller();
    if (el && keepFromBottom.current !== null) {
      el.scrollTop = el.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    }
  }, [msgs]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);

  function jumpTo(id: number) {
    const el = document.getElementById('m-' + id);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFlash(id);
    setTimeout(() => setFlash(0), 1400);
  }

  async function toggleHidden(m: ChatMsg) {
    if (await ctx.run(api(`/api/chat/${m.id}/${m.hidden ? 'show' : 'hide'}`, { method: 'POST' }))) {
      setMsgs((old) => old && old.map((x) => (x.id === m.id ? { ...x, hidden: !x.hidden } : x)));
    }
  }

  const ready = !!(chat.link || chat.base);

  // photos sent together become one album
  const items: Item[] = [];
  for (const m of msgs || []) {
    const last = items[items.length - 1];
    if (m.album && last && last.first.album === m.album) last.parts.push(m);
    else items.push({ first: m, parts: [m] });
  }

  function media(m: ChatMsg, inAlbum = false): ReactNode {
    if (!m.file) {
      if (!SHORT[m.kind] || m.kind === 'sticker') return null;
      const big = ['video', 'video_note', 'audio', 'voice', 'animation'].includes(m.kind);
      return <span className="small" style={{ opacity: 0.75 }}>{SHORT[m.kind]}{m.dur ? ` · ${mmss(m.dur)}` : ''}{big ? ' · больше 20 МБ, есть только в группе' : ''}</span>;
    }
    const fit = inAlbum ? { width: '100%', height: '100%', objectFit: 'cover' as const } : { width: '100%', maxHeight: 340, objectFit: 'cover' as const };
    switch (m.kind) {
      case 'photo':
        return (
          <button onClick={(ev) => { const s = ev.currentTarget.querySelector('.spoiler-media'); if (s) s.classList.remove('spoiler-media'); else setPhoto(file(m.id)); }}
            style={{ display: 'block', border: 'none', padding: 0, background: 'transparent', width: '100%', height: inAlbum ? '100%' : undefined }} aria-label="Открыть фото">
            <img src={file(m.id)} alt="Фото" loading="lazy" className={m.extra.spoiler ? 'spoiler-media' : undefined}
              style={{ display: 'block', borderRadius: inAlbum ? 4 : 12, aspectRatio: !inAlbum && m.extra.w ? `${m.extra.w} / ${m.extra.h}` : undefined, ...fit }} />
          </button>
        );
      case 'video':
        return <video controls playsInline preload="metadata" src={file(m.id)} style={{ display: 'block', borderRadius: inAlbum ? 4 : 12, background: '#000', ...fit }} />;
      case 'animation':
        return <video autoPlay loop muted playsInline src={file(m.id)} style={{ display: 'block', borderRadius: 12, ...fit }} />;
      case 'video_note':
        return <video controls playsInline preload="metadata" src={file(m.id)} style={{ width: 220, height: 220, borderRadius: '50%', objectFit: 'cover', background: '#000' }} />;
      case 'voice':
        return <audio controls preload="none" src={file(m.id)} style={{ width: 250, maxWidth: '100%', height: 40 }} />;
      case 'audio':
        return (
          <div className="col" style={{ gap: 4 }}>
            {(m.extra.title || m.extra.performer) && <span className="small b">{[m.extra.performer, m.extra.title].filter(Boolean).join(' — ')}</span>}
            <audio controls preload="none" src={file(m.id)} style={{ width: 250, maxWidth: '100%', height: 40 }} />
          </div>
        );
      case 'sticker':
        return m.extra.video
          ? <video autoPlay loop muted playsInline src={file(m.id)} style={{ width: 150, height: 150 }} />
          : <img src={file(m.id)} alt={m.text || 'Стикер'} loading="lazy" style={{ width: 150, height: 150, objectFit: 'contain' }} />;
      default:
        return null;
    }
  }

  function body(m: ChatMsg): ReactNode {
    if (m.kind === 'document') {
      return (
        <button onClick={() => inTelegram(m.id)} className="row" style={{ gap: 10, border: 'none', background: 'transparent', padding: 0, textAlign: 'left', color: 'inherit' }}>
          <span style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--accent)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Icon name="book" size={20} /></span>
          <span className="col" style={{ gap: 2, minWidth: 0 }}>
            <span className="b" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.extra.name}</span>
            <span className="tiny muted">{m.extra.size ? sizeLabel(m.extra.size) + ' · ' : ''}открыть в группе</span>
          </span>
        </button>
      );
    }
    if (m.kind === 'poll') {
      return (
        <div className="col" style={{ gap: 6 }}>
          <span className="b">{m.text}</span>
          <span className="tiny muted">{m.extra.quiz ? 'Викторина' : m.extra.anonymous ? 'Анонимный опрос' : 'Опрос'}</span>
          {(m.extra.options || []).map((o: string) => (
            <span key={o} className="row small" style={{ gap: 8 }}><span style={{ width: 16, height: 16, borderRadius: '50%', border: '1.5px solid currentColor', opacity: 0.6, flex: 'none' }} />{o}</span>
          ))}
          <button className="link-btn" onClick={() => inTelegram(m.id)} style={{ alignSelf: 'flex-start' }}>Голосовать в группе</button>
        </div>
      );
    }
    if (m.kind === 'location') return <span>📍 {m.text || 'Место'}</span>;
    if (m.kind === 'contact') return <span>👤 {m.text}</span>;
    return null;
  }

  // a plain function, not a component: re-rendering every 8 s must not restart a playing video
  function bubble(it: Item, showName: boolean) {
    const m = it.first;
    const caption = it.parts.find((p) => p.text) || m;
    const sticker = m.kind === 'sticker' && m.file;
    const round = m.kind === 'video_note' && m.file;
    const bare = sticker || round;
    const post = !!m.extra.post;
    const reacts = it.parts.flatMap((p) => p.reacts);
    const nameColor = post || m.isAuthor ? 'var(--accent-text)' : colorOf(m.uid, NAME_COLORS);
    const meta = (
      <div className="row tiny" style={{ gap: 10, justifyContent: 'flex-end', opacity: 0.7, flexWrap: 'wrap' }}>
        {admin && <button className="link-btn" onClick={() => toggleHidden(m)} style={{ color: 'inherit', fontWeight: 400 }}>{m.hidden ? 'Вернуть' : 'Скрыть'}</button>}
        {ready && <button className="link-btn" onClick={() => inTelegram(m.id)} style={{ color: m.mine ? 'inherit' : undefined }}>{post ? 'Комментировать' : 'Ответить'}</button>}
        {m.edited && <span>изменено</span>}
        <span>{hhmm(m.at)}</span>
      </div>
    );
    return (
      <div className={'bubble' + (m.mine ? ' mine' : '')} id={'m-' + m.id}
        style={{
          ...(bare ? { background: 'transparent', padding: 0 } : {}),
          ...(post ? { maxWidth: '100%', width: '100%' } : {}),
          ...(it.parts.length > 1 || (m.kind === 'photo' && m.file) || (m.kind === 'video' && m.file) ? { width: 280 } : {}),
          ...(m.hidden ? { opacity: 0.45 } : {}),
          ...(flash === m.id ? { boxShadow: '0 0 0 3px var(--accent)' } : {}),
          transition: 'box-shadow .3s'
        }}>
        {showName && !m.mine && (
          <div className="row small" style={{ gap: 6, alignItems: 'baseline' }}>
            <span className="b" style={{ color: nameColor }}>{m.author}</span>
            {post ? <span className="tiny muted">пост канала</span> : m.isAuthor && <span className="tiny muted">автор клуба</span>}
          </div>
        )}
        {m.fwd && <div className="small" style={{ color: 'var(--accent-text)' }}>Переслано от <b>{m.fwd}</b></div>}
        {m.replyName && (
          <button className="quote" onClick={() => jumpTo(m.replyTo)} style={{ textAlign: 'left', background: 'transparent', border: 'none', borderLeft: '3px solid currentColor', color: 'inherit', cursor: 'pointer', overflow: 'hidden' }}>
            <span className="b" style={{ display: 'block' }}>{m.replyName}</span>
            <span style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.replyText}</span>
          </button>
        )}
        {it.parts.length > 1 ? (
          <div style={{ display: 'grid', gridTemplateColumns: it.parts.length === 2 || it.parts.length === 4 ? '1fr 1fr' : 'repeat(3, 1fr)', gap: 2, borderRadius: 12, overflow: 'hidden' }}>
            {it.parts.map((p) => <div key={p.id} style={{ aspectRatio: '1', overflow: 'hidden' }}>{media(p, true)}</div>)}
          </div>
        ) : media(m)}
        {body(m)}
        {caption.text && m.kind !== 'sticker' && m.kind !== 'poll' && m.kind !== 'contact' && m.kind !== 'location' && (
          <div><RichText text={caption.text} entities={caption.entities} /></div>
        )}
        {sticker && !m.file && <div style={{ fontSize: 48, lineHeight: 1 }}>{m.text}</div>}
        {reacts.length > 0 && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {reacts.map((r) => (
              <span key={r.e} className="small" style={{ padding: '2px 8px', borderRadius: 999, background: r.mine ? 'var(--accent)' : 'var(--pill-bg)', color: r.mine ? 'var(--on-accent)' : 'var(--accent-text)' }}>
                {r.e} {r.n}
              </span>
            ))}
          </div>
        )}
        {meta}
      </div>
    );
  }

  return (
    <>
      <div className="row" style={{ gap: 12 }}>
        <div style={{ flex: 1 }}>
          <h1>Чат участниц</h1>
          <p className="sub">Всё, что пишут в группе клуба</p>
        </div>
      </div>

      {!msgs ? <Loading /> : (
        <section className="col" style={{ gap: 6 }}>
          {more && (
            <button className="btn ghost small" style={{ alignSelf: 'center' }} onClick={loadOlder} disabled={loadingOld}>
              {loadingOld ? 'Загружаю…' : 'Показать раньше'}
            </button>
          )}
          {msgs.length === 0 && (
            <div className="card" style={{ textAlign: 'center' }}>
              <span className="b">{ready ? 'Здесь появятся сообщения чата' : 'Чат скоро появится'}</span>
              <span className="small muted">Приложение показывает сообщения, написанные после того, как бот пришёл в группу.</span>
            </div>
          )}
          {items.map((it, i) => {
            const m = it.first, prev = items[i - 1]?.first, next = items[i + 1]?.first;
            const newDay = !prev || new Date(prev.at).toDateString() !== new Date(m.at).toDateString();
            const same = (a?: ChatMsg) => !!a && a.uid === m.uid && a.author === m.author && !a.extra.post && !m.extra.post && Math.abs(a.at - m.at) < 10 * 60000 && new Date(a.at).toDateString() === new Date(m.at).toDateString();
            const showName = newDay || !same(prev);
            const showAvatar = !same(next);
            return (
              <Fragment key={m.id}>
                {newDay && <div className="datesep"><span>{dayLabel(m.at)}</span></div>}
                {m.mine ? (
                  <div className="row" style={{ justifyContent: 'flex-end', marginTop: showName ? 6 : 0 }}>{bubble(it, showName)}</div>
                ) : m.extra.post ? (
                  <div className="row" style={{ alignItems: 'flex-end', gap: 8, marginTop: 10 }}>
                    <Avatar m={m} token={mediaToken} />{bubble(it, true)}
                  </div>
                ) : (
                  <div className="row" style={{ alignItems: 'flex-end', gap: 8, marginTop: showName ? 6 : 0 }}>
                    {showAvatar ? <Avatar m={m} token={mediaToken} /> : <span style={{ width: 34, flex: 'none' }} />}
                    {bubble(it, showName)}
                  </div>
                )}
              </Fragment>
            );
          })}
          <div ref={end} />
        </section>
      )}

      {ready && (
        <div style={{ position: 'sticky', bottom: -28, margin: '0 -20px -28px', padding: '10px 20px 14px', background: 'var(--bg)', borderTop: '1px solid var(--line)' }}>
          <button className="btn" style={{ width: '100%' }} onClick={() => inTelegram()}>
            <Icon name="send" size={18} /> Написать в чате
          </button>
        </div>
      )}

      {photo && (
        <div role="dialog" aria-label="Фото" onClick={() => setPhoto(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(0,0,0,.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <img src={photo} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
          <button className="round-btn" aria-label="Закрыть" onClick={() => setPhoto(null)} style={{ position: 'absolute', top: 'calc(14px + env(safe-area-inset-top))', right: 14, background: 'rgba(255,255,255,.15)', color: '#fff', border: 'none' }}>
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
    </>
  );
}
