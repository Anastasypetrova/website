import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { api } from '../api';
import { askWriteAccess, haptic, openLink, recall, remember } from '../tg';
import { ArtTile, Icon } from '../ui';
import { Challenges } from './Challenges';

interface Question { id: number; text: string; at: number; replies: { text: string; at: number }[] }

const when = (ms: number) => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export function AskCard({ ctx }: { ctx: Ctx }) {
  const [list, setList] = useState<Question[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Question[]>('/api/questions').then(setList).catch(() => setList([])); }, []);

  async function send() {
    if (busy || text.trim().length < 3) return;
    setBusy(true);
    // once: let the bot send the answer to Telegram as well
    if (!recall<boolean>('wa', 60 * 24 * 365)) { await askWriteAccess(); remember('wa', true); }
    const r = await ctx.run(api<Question[]>('/api/questions', { method: 'POST', body: { text } }));
    setBusy(false);
    if (!r) return;
    haptic('success');
    setText('');
    setList(r);
    ctx.toast('Вопрос отправлен Анастасии 💌');
  }

  return (
    <div className="card">
      <div className="row">
        <div className="tile" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--pill-bg)' }}>
          <Icon name="ask" size={22} color="var(--accent-text)" />
        </div>
        <div style={{ fontSize: 17, fontWeight: 500 }}>Вопрос лично Анастасии</div>
      </div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: 'var(--body)' }}>
        Напиши вопрос прямо здесь. Его увидит только Анастасия, другие подписчицы не увидят. Ответ придёт сюда и в чат с ботом клуба.
      </p>
      <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000}
        placeholder="Твой вопрос" style={{ resize: 'none', fontFamily: 'inherit' }} />
      <button className="btn" onClick={send} disabled={busy || text.trim().length < 3}>
        <Icon name="send" size={18} /> {busy ? 'Отправляю…' : 'Отправить'}
      </button>

      {list && list.length > 0 && (
        <div className="col" style={{ gap: 10, marginTop: 6 }}>
          <h3 className="label" style={{ margin: 0 }}>Мои вопросы</h3>
          {list.map((q) => (
            <div key={q.id} className="col" style={{ gap: 8, padding: 12, borderRadius: 16, background: 'var(--surface2)' }}>
              <div className="tiny muted">{when(q.at)}</div>
              <div style={{ fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{q.text}</div>
              {q.replies.length === 0 ? (
                <div className="tiny muted">Ждёт ответа</div>
              ) : q.replies.map((r, i) => (
                <div key={i} className="col" style={{ gap: 4, padding: '10px 12px', borderRadius: 14, background: 'var(--surface)', borderLeft: '3px solid var(--accent)' }}>
                  <span className="tiny b" style={{ color: 'var(--accent-text)' }}>Анастасия · {when(r.at)}</span>
                  <span style={{ fontSize: 15, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{r.text}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Groups({ ctx }: { ctx: Ctx }) {
  return (
    <>
      <div>
        <h1>Общение</h1>
        <p className="sub">Вопрос Анастасии, челленджи и группы клуба</p>
      </div>

      <section className="col">
        <h2 className="label">Задать вопрос</h2>
        <AskCard ctx={ctx} />
      </section>

      <Challenges ctx={ctx} embedded />

      <section className="col">
        <h2 className="label">Группы по интересам</h2>
        {ctx.session.groups.map((g) => (
          <button key={g.url} className="list-btn" onClick={() => openLink(g.url)}>
            <ArtTile art={g.art} tile={g.tile} />
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <div style={{ fontSize: 16, fontWeight: 500 }}>{g.name}</div>
              <div className="small muted">{g.desc}</div>
            </div>
            <Icon name="right" size={18} color="var(--muted)" />
          </button>
        ))}
      </section>
    </>
  );
}
