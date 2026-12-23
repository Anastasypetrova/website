import type { Ctx } from '../App';
import { openLink } from '../tg';
import { ArtTile, Icon, Steps } from '../ui';

/** Post in the channel that explains how to write to the channel's DMs. */
const DM_POST = 133;

export function AskCard({ ctx }: { ctx: Ctx }) {
  return (
    <div className="card">
      <div className="row">
        <div className="tile" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--pill-bg)' }}>
          <Icon name="ask" size={22} color="var(--accent-text)" />
        </div>
        <div style={{ fontSize: 17, fontWeight: 500 }}>Вопрос лично Анастасии</div>
      </div>
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.45, color: 'var(--body)' }}>
        Пиши в личные сообщения канала, так Анастасия точно увидит. Другие подписчики твоё сообщение не увидят.
      </p>
      <Steps items={['Открой канал Forever Young Club', 'Внизу нажми на значок облачка', 'Напиши вопрос и отправь']} />
      <p className="small muted" style={{ margin: 0 }}>Если значка нет, обнови Telegram.</p>
      <button className="btn" onClick={() => openLink(`${ctx.session.channelLink}/${DM_POST}`)}>Открыть канал</button>
    </div>
  );
}

export function Groups({ ctx }: { ctx: Ctx }) {
  const challenges = ctx.me.challenges.filter((c) => c.group);
  return (
    <>
      <div>
        <h1>Общение</h1>
        <p className="sub">Вопрос лично Анастасии и группы клуба</p>
      </div>

      <section className="col">
        <h2 className="label">Задать вопрос</h2>
        <AskCard ctx={ctx} />
      </section>

      <section className="col">
        <h2 className="label">По интересам</h2>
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

      <section className="col">
        <h2 className="label">Группы челленджей</h2>
        {challenges.map((c) => (
          <button key={c.id} className="list-btn" onClick={() => openLink(c.group)}>
            <ArtTile art={c.art} tile={c.tile} />
            <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <div style={{ fontSize: 16, fontWeight: 500 }}>{c.name}</div>
              <div className="small muted">{c.joined ? 'Ты в челлендже' : 'Можно присоединиться'}</div>
            </div>
            <Icon name="right" size={18} color="var(--muted)" />
          </button>
        ))}
      </section>
    </>
  );
}
