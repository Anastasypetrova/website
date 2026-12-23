import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../App';
import { api, type ChatMsg } from '../api';
import { confirm } from '../tg';
import { Icon, Loading } from '../ui';

const time = (ms: number) => {
  const d = new Date(ms);
  const t = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? t : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ', ' + t;
};

export function Chat({ ctx }: { ctx: Ctx }) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [text, setText] = useState('');
  const [reply, setReply] = useState<ChatMsg | null>(null);
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);

  async function load() {
    const r = await api<ChatMsg[]>('/api/chat').catch(() => null);
    if (!r) return;
    setMsgs(r);
    const newest = r[r.length - 1]?.id || 0;
    if (newest !== lastId.current) {
      lastId.current = newest;
      setTimeout(() => end.current?.scrollIntoView({ block: 'end' }), 30);
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, []);

  async function send() {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    const ok = await ctx.run(api('/api/chat', { method: 'POST', body: { text: t, replyTo: reply?.id } }));
    setSending(false);
    if (ok) {
      setText('');
      setReply(null);
      load();
    }
  }

  async function report(m: ChatMsg) {
    if (!(await confirm('Пожаловаться на это сообщение? Анастасия посмотрит его.'))) return;
    if (await ctx.run(api(`/api/chat/${m.id}/report`, { method: 'POST' }))) ctx.toast('Спасибо, жалоба отправлена');
  }

  return (
    <>
      <div>
        <h1>Чат FYC</h1>
        <p className="sub">Общий чат участниц клуба</p>
      </div>

      <button className="list-btn" onClick={() => ctx.go('groups')}>
        <Icon name="ask" size={22} color="var(--accent-text)" />
        <div className="col" style={{ flex: 1, gap: 2 }}>
          <span className="b">Вопрос лично Анастасии</span>
          <span className="tiny muted">В личку канала, другие не увидят</span>
        </div>
        <Icon name="right" size={18} color="var(--muted)" />
      </button>

      {!msgs ? <Loading /> : (
        <section className="col" style={{ gap: 12 }}>
          {msgs.length === 0 && <p className="muted" style={{ textAlign: 'center' }}>Здесь пока тихо. Напиши первой!</p>}
          {msgs.map((m) => (
            <div key={m.id} className={'bubble' + (m.mine ? ' mine' : '')}>
              {!m.mine && (
                <div className="row small" style={{ gap: 6, alignItems: 'baseline' }}>
                  <span className="b" style={{ color: 'var(--accent-text)' }}>{m.author}</span>
                  {m.isAuthor && <span className="tiny muted">автор клуба</span>}
                </div>
              )}
              {m.quote && <div className="quote">{m.quote}</div>}
              <div>{m.text}</div>
              <div className="row tiny" style={{ gap: 12, justifyContent: 'flex-end', opacity: 0.7 }}>
                {!m.mine && <button className="link-btn" onClick={() => report(m)} style={{ color: 'inherit', fontWeight: 400 }}>Пожаловаться</button>}
                <button className="link-btn" onClick={() => setReply(m)}>Ответить</button>
                <span>{time(m.at)}</span>
              </div>
            </div>
          ))}
          <div ref={end} />
        </section>
      )}

      <div style={{ position: 'sticky', bottom: -28, margin: '0 -20px -28px', padding: '10px 20px 14px', background: 'var(--bg)', borderTop: '1px solid var(--line)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {reply && (
          <div className="row small" style={{ gap: 8 }}>
            <div className="quote" style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Ответ {reply.author}: {reply.text}</div>
            <button className="link-btn" onClick={() => setReply(null)} aria-label="Отменить ответ"><Icon name="close" size={16} /></button>
          </div>
        )}
        <div className="row" style={{ gap: 8 }}>
          <textarea className="input" rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Написать в чат…" aria-label="Сообщение"
            style={{ minHeight: 46, maxHeight: 120, resize: 'none', padding: '12px 14px' }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className="btn" onClick={send} disabled={!text.trim() || sending} aria-label="Отправить" style={{ width: 46, minHeight: 46, padding: 0, flex: 'none' }}>
            <Icon name="send" />
          </button>
        </div>
      </div>
    </>
  );
}
