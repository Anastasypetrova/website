import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api, type Post } from '../api';
import { Avatar, Icon, colorFor } from '../ui';
import { confirm } from '../tg';

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'только что';
  if (m < 60) return `${m} мин назад`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ч назад`;
  return new Date(ms).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
};

/** What people write after the practice in this room. */
export function Feed({ ctx, medId }: { ctx: Ctx; medId: string }) {
  const m = ctx.st.meds.find((x) => x.id === medId);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [text, setText] = useState('');
  const load = () => api<Post[]>(`/api/feed/${medId}`).then(setPosts).catch((e) => { setPosts([]); ctx.flash(e.message); });
  useEffect(() => { load(); }, [medId]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (p: Post, what: 'like' | 'report' | 'delete') => {
    if (what === 'report' && !(await confirm('Пожаловаться на этот отклик? Анастасия посмотрит его.'))) return;
    if (what === 'delete' && !(await confirm('Удалить твой отклик?'))) return;
    if (what === 'like') setPosts((ps) => ps!.map((x) => x.id === p.id ? { ...x, liked: !x.liked, hearts: x.hearts + (x.liked ? -1 : 1) } : x));
    const ok = await ctx.run(api(`/api/posts/${p.id}/${what}`, { body: {} }));
    if (ok && what === 'report') { ctx.flash('Спасибо, Анастасия посмотрит'); setPosts((ps) => ps!.map((x) => x.id === p.id ? { ...x, reported: true } : x)); }
    if (ok && what === 'delete') setPosts((ps) => ps!.filter((x) => x.id !== p.id));
  };
  const send = async () => {
    const ok = await ctx.run(api(`/api/feed/${medId}`, { body: { text } }));
    if (ok) { setText(''); load(); }
  };

  return (
    <div className="overlay">
      <main className="page" style={{ paddingBottom: 30 }}>
        <button type="button" className="back" onClick={ctx.close}><Icon name="back" size={18} /><span>Назад</span></button>
        <div className="col" style={{ gap: 2, padding: '0 4px' }}>
          <h1 style={{ fontSize: 22 }}>Отклики</h1>
          <span className="sub">{m?.title}</span>
        </div>
        <div className="card col" style={{ gap: 8 }}>
          <textarea className="field" style={{ minHeight: 70 }} placeholder="Как прошла практика?" value={text} maxLength={600} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn ink small" disabled={!text.trim()} onClick={send}>Отправить</button>
        </div>
        {posts === null && <div className="center"><div className="spinner" /></div>}
        {posts?.length === 0 && <p className="sub" style={{ padding: '0 4px' }}>Здесь пока тихо. Напиши первым, как прошла практика.</p>}
        {posts?.map((p) => (
          <article key={p.id} className="card col" style={{ gap: 6, padding: '12px 14px' }}>
            <div className="row" style={{ gap: 8 }}>
              <Avatar name={p.name} color={colorFor(p.name)} />
              <b style={{ fontSize: 14 }}>{p.name}</b>
              <span className="small">{[p.day, ago(p.at)].filter(Boolean).join(' · ')}</span>
            </div>
            {p.feel && <span style={{ alignSelf: 'flex-start', fontSize: 12, fontWeight: 700, padding: '3px 9px', borderRadius: 999, background: '#F6E1D2', color: 'var(--accent-ink)' }}>{p.feel}</span>}
            {p.text && <p style={{ fontSize: 15, whiteSpace: 'pre-wrap' }}>{p.text}</p>}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button type="button" aria-pressed={p.liked} onClick={() => act(p, 'like')} style={{ border: 'none', background: 'none', padding: 4, display: 'flex', alignItems: 'center', gap: 5, color: p.liked ? '#C0392B' : 'var(--mute)', fontWeight: 700, fontSize: 13 }}>
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill={p.liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8"><path d="M12 21c-5-3-8-6.5-8-10.5A4.5 4.5 0 0 1 12 8a4.5 4.5 0 0 1 8 2.5c0 4-3 7.5-8 10.5z" /></svg>
                {p.hearts || ''}
              </button>
              {p.mine
                ? <button type="button" className="btn ghost small" style={{ height: 30, color: 'var(--mute)' }} onClick={() => act(p, 'delete')}>Удалить</button>
                : <button type="button" className="btn ghost small" style={{ height: 30, color: 'var(--mute)' }} disabled={p.reported} onClick={() => act(p, 'report')}>{p.reported ? 'Жалоба отправлена' : 'Пожаловаться'}</button>}
            </div>
          </article>
        ))}
      </main>
    </div>
  );
}
