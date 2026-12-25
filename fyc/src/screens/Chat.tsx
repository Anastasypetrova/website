import { useEffect, useRef, useState } from 'react';
import type { Ctx } from '../App';
import { api, type ChatMsg } from '../api';
import { openLink } from '../tg';
import { Icon, Loading } from '../ui';

const time = (ms: number) => {
  const d = new Date(ms);
  const t = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return new Date().toDateString() === d.toDateString() ? t : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ', ' + t;
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** What we show for media the app does not play itself. */
const LABEL: Record<string, string> = {
  video: '🎬 Видео', video_note: '⚪️ Кружок', animation: '🎞 GIF', audio: '🎵 Аудио', document: '📎 Файл', poll: '📊 Опрос', sticker: '', photo: '🖼 Фото', voice: '🎤 Голосовое'
};

export function Chat({ ctx }: { ctx: Ctx }) {
  const { chat, mediaToken, admin } = ctx.session;
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastId = useRef(0);
  const file = (id: number) => `/api/gfile/${id}?t=${encodeURIComponent(mediaToken)}`;
  const inTelegram = (id?: number) => openLink(id && chat.base ? `${chat.base}/${id}` : chat.link || chat.base);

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
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);

  async function toggle(m: ChatMsg) {
    if (await ctx.run(api(`/api/chat/${m.id}/${m.hidden ? 'show' : 'hide'}`, { method: 'POST' }))) load();
  }

  const ready = !!(chat.link || chat.base);

  return (
    <>
      <div>
        <h1>Чат участниц</h1>
        <p className="sub">Сообщения из группы клуба. Чтобы написать, нажми кнопку внизу</p>
      </div>

      {!msgs ? <Loading /> : (
        <section className="col" style={{ gap: 12 }}>
          {msgs.length === 0 && (
            <div className="card" style={{ textAlign: 'center' }}>
              <span className="b">{ready ? 'Здесь появятся новые сообщения чата' : 'Чат скоро появится'}</span>
              <span className="small muted">Приложение показывает сообщения, написанные после того, как бот пришёл в группу.</span>
            </div>
          )}
          {msgs.map((m) => (
            <div key={m.id} className={'bubble' + (m.mine ? ' mine' : '')} style={m.hidden ? { opacity: 0.45 } : undefined}>
              {!m.mine && (
                <div className="row small" style={{ gap: 6, alignItems: 'baseline' }}>
                  <span className="b" style={{ color: m.mine ? 'inherit' : 'var(--accent-text)' }}>{m.author}</span>
                  {m.isAuthor && <span className="tiny muted">автор клуба</span>}
                </div>
              )}
              {m.quote && <div className="quote" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.quote}</div>}
              {m.kind === 'photo' && m.file && (
                <img src={file(m.id)} alt="Фото" loading="lazy" style={{ display: 'block', width: '100%', maxWidth: 280, borderRadius: 12, marginTop: 2 }} />
              )}
              {m.kind === 'voice' && m.file && (
                <audio controls preload="none" src={file(m.id)} style={{ width: 240, maxWidth: '100%', height: 40 }} />
              )}
              {m.kind === 'video_note' && m.file && (
                <video controls playsInline preload="metadata" src={file(m.id)} style={{ width: 200, height: 200, borderRadius: '50%', objectFit: 'cover', background: '#000' }} />
              )}
              {m.kind === 'audio' && m.file && (
                <audio controls preload="none" src={file(m.id)} style={{ width: 240, maxWidth: '100%', height: 40 }} />
              )}
              {m.kind === 'animation' && m.file && (
                <video autoPlay loop muted playsInline src={file(m.id)} style={{ width: '100%', maxWidth: 240, borderRadius: 12 }} />
              )}
              {m.kind === 'video' && m.file && (
                <video controls playsInline preload="metadata" src={file(m.id)} style={{ width: '100%', maxWidth: 280, borderRadius: 12, background: '#000' }} />
              )}
              {LABEL[m.kind] && !m.file && (
                <span className="small" style={{ opacity: 0.75 }}>
                  {LABEL[m.kind]}{m.dur ? ` · ${mmss(m.dur)}` : ''}
                  {['video', 'video_note', 'audio', 'voice'].includes(m.kind) ? ' · больше 20 МБ, есть только в группе' : ' · есть в группе'}
                </span>
              )}
              {m.text && <div style={m.kind === 'sticker' ? { fontSize: 40, lineHeight: 1 } : undefined}>{m.text}</div>}
              <div className="row tiny" style={{ gap: 12, justifyContent: 'flex-end', opacity: 0.7 }}>
                {admin && <button className="link-btn" onClick={() => toggle(m)} style={{ color: 'inherit', fontWeight: 400 }}>{m.hidden ? 'Вернуть' : 'Скрыть'}</button>}
                {ready && <button className="link-btn" onClick={() => inTelegram(m.id)}>Ответить</button>}
                <span>{time(m.at)}</span>
              </div>
            </div>
          ))}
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
    </>
  );
}
