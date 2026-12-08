/* ------------------------------------------------------------------
   A WhatsApp assistant that asks sauna companies for their prices and
   keeps the conversation going on its own.

   WhatsApp Cloud API (Meta) delivers their messages to /webhook; Claude
   writes each reply; every chat is kept in KV.

     GET  /webhook   Meta's one-time address check
     POST /webhook   incoming messages
     POST /start     send the opening message to everyone not yet contacted
     GET  /report    all chats as text; ?summary=1 adds a price table
     POST /say       the owner answers a question the bot could not
     GET  /media     download a file a company sent

   Everything except /webhook needs the admin key.
   ------------------------------------------------------------------ */
import Anthropic from '@anthropic-ai/sdk';
import { CONTACTS, OPENING, SUMMARY_SYSTEM, SYSTEM, type Contact } from './brief';

export interface Env {
  CHATS: KVNamespace;
  ANTHROPIC_API_KEY: string;
  WA_TOKEN: string;
  WA_PHONE_ID: string;
  WA_APP_SECRET: string;
  WA_VERIFY_TOKEN: string;
  ADMIN_TOKEN: string;
  GRAPH_VERSION: string;
  TEMPLATE_NAME: string;
  TEMPLATE_LANG: string;
  MODEL: string;
  /** The bot stops answering a chat after this many of its own messages. */
  MAX_REPLIES: string;
  /** Seconds to wait for a company to finish typing several messages. */
  WAIT_SECONDS: string;
}

type Status = 'opened' | 'talking' | 'done' | 'ask_owner';

interface Turn {
  from: 'us' | 'them';
  text: string;
  at: string;
  id?: string;
}

interface Chat {
  wa: string;
  name: string;
  status: Status;
  turns: Turn[];
  media: { id: string; kind: string; filename?: string; at: string }[];
}

const key = (wa: string) => `chat:${wa}`;
const now = () => new Date().toISOString();
const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

/* ---------- WhatsApp ---------- */

async function graph(env: Env, body: Record<string, unknown>): Promise<{ ok: boolean; detail: string }> {
  const res = await fetch(`https://graph.facebook.com/${env.GRAPH_VERSION}/${env.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WA_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  return { ok: res.ok, detail: res.ok ? 'sent' : `${res.status} ${(await res.text()).slice(0, 300)}` };
}

const sendText = (env: Env, to: string, body: string) =>
  graph(env, { to, type: 'text', text: { body, preview_url: false } });

const sendOpening = (env: Env, to: string) =>
  graph(env, { to, type: 'template', template: { name: env.TEMPLATE_NAME, language: { code: env.TEMPLATE_LANG } } });

/** Meta signs every delivery with the app secret; anything else is not from WhatsApp. */
async function signedByMeta(env: Env, raw: string, header: string | null): Promise<boolean> {
  if (!header || !header.startsWith('sha256=')) return false;
  const k = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(env.WA_APP_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const given = header.slice(7);
  if (given.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}

/** What a company sent, as one line of text the model can read. */
function readMessage(m: any): { text: string; media?: { id: string; kind: string; filename?: string } } {
  switch (m.type) {
    case 'text':
      return { text: m.text?.body ?? '' };
    case 'button':
      return { text: m.button?.text ?? '' };
    case 'interactive':
      return { text: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '' };
    case 'image':
    case 'document':
    case 'video':
    case 'audio':
    case 'sticker': {
      const part = m[m.type] ?? {};
      const label = part.filename ? `${m.type}: ${part.filename}` : m.type;
      return {
        text: `[sent a ${label}]${part.caption ? ' ' + part.caption : ''}`,
        media: part.id ? { id: part.id, kind: m.type, filename: part.filename } : undefined,
      };
    }
    default:
      return { text: `[sent a ${m.type ?? 'message'} that cannot be read]` };
  }
}

/* ---------- Claude ---------- */

function claude(env: Env) {
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

async function ask(env: Env, system: string, messages: Anthropic.Beta.BetaMessageParam[]): Promise<string | null> {
  const res = await claude(env).beta.messages.create({
    model: env.MODEL,
    max_tokens: 16000,
    // If the model declines a request, the API retries it on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium' },
    system,
    messages,
  });
  if (res.stop_reason === 'refusal') return null;
  return res.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

/** Splits the model's answer into the message to send and what happens next. */
export function parseReply(raw: string): { message: string; status: Status } {
  const m = raw.match(/\n?\s*STATUS:\s*(continue|done|ask_owner)\s*$/i);
  const word = m ? m[1].toLowerCase() : 'continue';
  const message = (m ? raw.slice(0, m.index) : raw).trim();
  return { message, status: word === 'continue' ? 'talking' : (word as Status) };
}

async function nextReply(env: Env, chat: Chat) {
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: 'user', content: `(Start of the WhatsApp chat with ${chat.name}. Your messages are the assistant turns.)` },
    ...chat.turns.map((t) => ({
      role: t.from === 'us' ? ('assistant' as const) : ('user' as const),
      content: t.text || '[empty message]',
    })),
  ];
  const raw = await ask(env, SYSTEM, messages);
  return raw ? parseReply(raw) : null;
}

/* ---------- a message arrives ---------- */

async function onMessage(env: Env, m: any): Promise<void> {
  const contact = CONTACTS.find((c) => c.wa === m.from);
  // Only the companies on the list get an answer. Anyone else who finds the
  // number is left alone rather than handed to the model.
  if (!contact) return;

  const stored = await env.CHATS.get<Chat>(key(contact.wa), 'json');
  const chat: Chat = stored ?? { wa: contact.wa, name: contact.name, status: 'talking', turns: [], media: [] };
  if (chat.turns.some((t) => t.id === m.id)) return; // Meta delivers twice now and then

  const got = readMessage(m);
  chat.turns.push({ from: 'them', text: got.text, at: now(), id: m.id });
  if (got.media) chat.media.push({ ...got.media, at: now() });
  await env.CHATS.put(key(chat.wa), JSON.stringify(chat));

  if (chat.status === 'done') return;
  const said = chat.turns.filter((t) => t.from === 'us').length;
  if (said >= Number(env.MAX_REPLIES)) return;

  // People send three short messages in a row. Wait, and let only the
  // newest one be answered, with all of them in view.
  await new Promise((r) => setTimeout(r, Number(env.WAIT_SECONDS) * 1000));
  const fresh = (await env.CHATS.get<Chat>(key(chat.wa), 'json')) ?? chat;
  const last = fresh.turns[fresh.turns.length - 1];
  if (!last || last.id !== m.id) return;

  const reply = await nextReply(env, fresh);
  if (!reply) return;
  if (reply.message && reply.message !== 'SKIP') {
    const sent = await sendText(env, fresh.wa, reply.message);
    if (!sent.ok) {
      console.log('send failed', fresh.name, sent.detail);
      return;
    }
    fresh.turns.push({ from: 'us', text: reply.message, at: now() });
  }
  fresh.status = reply.status;
  await env.CHATS.put(key(fresh.wa), JSON.stringify(fresh));
}

/* ---------- the owner's side ---------- */

function allowed(env: Env, req: Request, url: URL): boolean {
  const given = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? url.searchParams.get('key') ?? '';
  return !!env.ADMIN_TOKEN && given === env.ADMIN_TOKEN;
}

async function start(env: Env, only: string[] | undefined) {
  const out: { name: string; wa: string; result: string }[] = [];
  for (const c of CONTACTS as Contact[]) {
    if (only && !only.includes(c.wa)) continue;
    if (await env.CHATS.get(key(c.wa))) {
      out.push({ name: c.name, wa: c.wa, result: 'already contacted' });
      continue;
    }
    const sent = await sendOpening(env, c.wa);
    if (sent.ok) {
      const chat: Chat = {
        wa: c.wa,
        name: c.name,
        status: 'opened',
        turns: [{ from: 'us', text: OPENING, at: now() }],
        media: [],
      };
      await env.CHATS.put(key(c.wa), JSON.stringify(chat));
    }
    out.push({ name: c.name, wa: c.wa, result: sent.detail });
  }
  return out;
}

async function chats(env: Env): Promise<Chat[]> {
  const out: Chat[] = [];
  for (const c of CONTACTS) {
    const chat = await env.CHATS.get<Chat>(key(c.wa), 'json');
    if (chat) out.push(chat);
  }
  return out;
}

const LABEL: Record<Status, string> = {
  opened: 'написали, ответа пока нет',
  talking: 'идёт разговор',
  done: 'разговор закончен',
  ask_owner: 'ЖДЁТ ТВОЕГО ОТВЕТА',
};

function transcript(list: Chat[]): string {
  if (!list.length) return 'Пока никому не написали.';
  return list
    .map((c) => {
      const lines = c.turns.map((t) => `  ${t.at.slice(0, 16).replace('T', ' ')}  ${t.from === 'us' ? 'бот' : 'они'}: ${t.text}`);
      const files = c.media.map((f) => `  файл: ${f.filename ?? f.kind}  /media?id=${f.id}`);
      return [`${c.name} (+${c.wa}) — ${LABEL[c.status]}`, ...lines, ...files].join('\n');
    })
    .join('\n\n');
}

async function report(env: Env, withSummary: boolean): Promise<string> {
  const list = await chats(env);
  const body = transcript(list);
  if (!withSummary || !list.length) return body;
  const summary = await ask(env, SUMMARY_SYSTEM, [{ role: 'user', content: body }]);
  return `${summary ?? 'Сводку собрать не получилось, ниже сами переписки.'}\n\n---\n\n${body}`;
}

async function say(env: Env, wa: string, message: string) {
  const chat = await env.CHATS.get<Chat>(key(wa), 'json');
  if (!chat) return { ok: false, detail: 'no chat with this number' };
  const sent = await sendText(env, wa, message);
  if (sent.ok) {
    chat.turns.push({ from: 'us', text: message, at: now() });
    chat.status = 'talking';
    await env.CHATS.put(key(wa), JSON.stringify(chat));
  }
  return sent;
}

async function media(env: Env, id: string): Promise<Response> {
  const auth = { authorization: `Bearer ${env.WA_TOKEN}` };
  const meta = await fetch(`https://graph.facebook.com/${env.GRAPH_VERSION}/${encodeURIComponent(id)}`, { headers: auth });
  if (!meta.ok) return text('Файл не найден. WhatsApp хранит файлы около 30 дней.', 404);
  const info = (await meta.json()) as { url: string; mime_type?: string };
  const file = await fetch(info.url, { headers: auth });
  return new Response(file.body, {
    status: file.status,
    headers: { 'content-type': info.mime_type ?? 'application/octet-stream' },
  });
}

/* ---------- routes ---------- */

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/webhook' && req.method === 'GET') {
      const ok =
        url.searchParams.get('hub.mode') === 'subscribe' &&
        !!env.WA_VERIFY_TOKEN &&
        url.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN;
      return ok ? text(url.searchParams.get('hub.challenge') ?? '') : text('forbidden', 403);
    }

    if (url.pathname === '/webhook' && req.method === 'POST') {
      const raw = await req.text();
      if (!(await signedByMeta(env, raw, req.headers.get('x-hub-signature-256')))) return text('forbidden', 403);
      let payload: any;
      try {
        payload = JSON.parse(raw);
      } catch {
        return text('bad request', 400);
      }
      const incoming: any[] = [];
      for (const e of payload.entry ?? [])
        for (const ch of e.changes ?? []) for (const m of ch.value?.messages ?? []) incoming.push(m);
      // Answer Meta at once (it retries slow deliveries) and do the work after.
      ctx.waitUntil(
        Promise.all(incoming.map((m) => onMessage(env, m).catch((err) => console.log('message failed', String(err))))),
      );
      return text('ok');
    }

    if (!allowed(env, req, url)) return text('not found', 404);

    if (url.pathname === '/start' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { only?: string[] };
      return json(await start(env, body.only));
    }
    if (url.pathname === '/report' && req.method === 'GET') {
      return text(await report(env, url.searchParams.get('summary') === '1'));
    }
    if (url.pathname === '/say' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { wa?: string; text?: string };
      if (!body.wa || !body.text) return json({ ok: false, detail: 'need wa and text' }, 400);
      return json(await say(env, body.wa, body.text));
    }
    if (url.pathname === '/media' && req.method === 'GET') {
      return media(env, url.searchParams.get('id') ?? '');
    }
    return text('not found', 404);
  },
} satisfies ExportedHandler<Env>;
