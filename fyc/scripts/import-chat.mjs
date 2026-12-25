// Loads the old history of the club's discussion group into the app's chat, from a Telegram Desktop export (HTML).
//
//   WEBHOOK_SECRET=... node scripts/import-chat.mjs <ChatExport.zip | folder> [--dry] [--no-media]
//
// Text, authors, dates, replies, forwards, formatting and reaction counts come from messages*.html.
// Photos, voices, round videos, stickers and files up to 20 MB are given to the bot (/api/chat-file):
// first it tries to forward the message from the group (no upload needed), otherwise the file from the export is sent.
// Telegram exports have no user ids: authors are matched by name to people who already used the app or wrote in
// the chat after the bot joined; the rest get a stable stand-in id (negative) for colours and initials.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const APP = process.env.APP_URL || 'https://fyc-club.anastasy-petrova.workers.dev';
const KEY = process.env.WEBHOOK_SECRET || (process.env.WEBHOOK_SECRET_FILE && readFileSync(process.env.WEBHOOK_SECRET_FILE, 'utf8').trim());
const args = process.argv.slice(2);
const src = args.find((a) => !a.startsWith('--'));
const dry = args.includes('--dry');
const noMedia = args.includes('--no-media');
if (!src || (!KEY && !dry)) {
  console.error('usage: WEBHOOK_SECRET=... node scripts/import-chat.mjs <ChatExport.zip | folder> [--dry] [--no-media]');
  process.exit(1);
}
const LIMIT = 20 * 1000 * 1000;

// ---------- unpack (Python fixes Cyrillic names that Mac zips store without the UTF-8 flag)
const work = mkdtempSync(join(tmpdir(), 'fyc-chat-'));
let root = src;
if (src.endsWith('.zip')) {
  execFileSync('python3', ['-I', '-c', `
import sys, zipfile, os
z = zipfile.ZipFile(sys.argv[1])
for i in z.infolist():
    if i.filename.startswith('__MACOSX') or i.is_dir(): continue
    n = i.filename if i.flag_bits & 0x800 else i.filename.encode('cp437').decode('utf-8', 'replace')
    if ${noMedia ? "not n.endswith('.html')" : 'False'}: continue
    if '/css/' in n or '/js/' in n or '/images/' in n: continue
    dst = os.path.join(sys.argv[2], n); os.makedirs(os.path.dirname(dst), exist_ok=True)
    with z.open(i) as f, open(dst, 'wb') as o:
        while (b := f.read(1 << 20)): o.write(b)
`, src, work], { stdio: 'inherit' });
  root = join(work, readdirSync(work).find((d) => statSync(join(work, d)).isDirectory()));
}

// ---------- HTML → text + Telegram entities (offsets in UTF-16 units, like JavaScript strings)
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|quot|amp|lt|gt|apos|nbsp);/gi, (_, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' }[e.toLowerCase()]);

function richText(html) {
  let text = '';
  const entities = [];
  const stack = [];
  const re = /<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { text += decode(m[4]); continue; }
    const [, close, tagRaw, attrs] = m;
    const tag = tagRaw.toLowerCase();
    if (tag === 'br') { text += '\n'; continue; }
    if (!close) {
      let type = null, extra = {};
      if (tag === 'strong' || tag === 'b') type = 'bold';
      else if (tag === 'em' || tag === 'i') type = 'italic';
      else if (tag === 'u') type = 'underline';
      else if (tag === 's' || tag === 'strike' || tag === 'del') type = 'strikethrough';
      else if (tag === 'code') type = 'code';
      else if (tag === 'pre') type = 'pre';
      else if (tag === 'blockquote') type = 'blockquote';
      else if (tag === 'span' && /spoiler/.test(attrs)) type = 'spoiler';
      else if (tag === 'a') {
        const href = decode((attrs.match(/href="([^"]*)"/) || [])[1] || '');
        const onclick = (attrs.match(/onclick="([^"]*)"/) || [])[1] || '';
        if (/ShowHashtag/.test(onclick)) type = 'hashtag';
        else if (/ShowCashtag/.test(onclick)) type = 'cashtag';
        else if (/ShowBotCommand/.test(onclick)) type = 'bot_command';
        else if (/ShowMentionName/.test(onclick)) type = 'text_mention';
        else if (/^mailto:/.test(href)) type = 'email';
        else if (href) { type = 'text_link'; extra = { url: href }; }
      }
      if (!/^(br|img|hr|input)$/.test(tag) && !/\/$/.test(attrs)) stack.push({ tag, type, extra, start: text.length });
    } else {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        const o = stack.splice(i, 1)[0];
        if (o.type && text.length > o.start) {
          const e = { type: o.type, offset: o.start, length: text.length - o.start, ...o.extra };
          if (e.type === 'text_link') {
            const shown = text.slice(o.start);
            if (shown === e.url || 'https://' + shown === e.url || 'http://' + shown === e.url) { e.type = 'url'; delete e.url; }
            else if (/^@\w+$/.test(shown) && /t\.me\//.test(e.url)) { e.type = 'mention'; delete e.url; }
          }
          entities.push(e);
        }
        break;
      }
    }
  }
  // the export wraps text in line breaks and spaces: trim them and shift the entities
  const lead = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const out = entities
    .map((e) => ({ ...e, offset: e.offset - lead }))
    .map((e) => ({ ...e, offset: Math.max(0, e.offset), length: Math.min(e.length, trimmed.length - Math.max(0, e.offset)) }))
    .filter((e) => e.length > 0);
  return { text: trimmed, entities: out };
}

// The inner HTML of the first <div class="cls"> in a block, matching nested divs.
function divInner(html, cls) {
  const start = html.search(new RegExp(`<div class="${cls}"[^>]*>`));
  if (start < 0) return null;
  const open = html.indexOf('>', start) + 1;
  let depth = 1, i = open;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = open;
  let m;
  while ((m = re.exec(html))) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (depth === 0) return html.slice(open, m.index);
    i = m.index;
  }
  return html.slice(open);
}
const strip = (s) => decode((s || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

function parseDate(title) {
  // "03.12.2026 12:25:31 UTC+03:00"
  const m = title.match(/(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})(?: UTC([+-]\d{2}):(\d{2}))?/);
  if (!m) return 0;
  const [, d, mo, y, h, mi, s, tzh = '+00', tzm = '00'] = m;
  const off = (Number(tzh) * 60 + Math.sign(Number(tzh) || 1) * Number(tzm)) * 60000;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - off;
}

function kindOf(href, cls) {
  const folder = href.split('/')[0];
  const ext = (href.split('.').pop() || '').toLowerCase();
  if (folder === 'photos' || cls.includes('photo_wrap')) return 'photo';
  if (folder === 'voice_messages') return 'voice';
  if (folder === 'round_video_messages') return 'video_note';
  if (folder === 'stickers') return ext === 'tgs' ? 'sticker_tgs' : 'sticker';
  if (folder === 'video_files') return /gif/i.test(href) || cls.includes('animated') ? 'animation' : 'video';
  if (['mp3', 'm4a', 'ogg', 'oga', 'wav', 'flac', 'opus'].includes(ext)) return 'audio';
  if (['mp4', 'mov', 'webm'].includes(ext)) return 'video';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'photo';
  return 'document';
}

// ---------- read all pages
const pages = readdirSync(root).filter((f) => /^messages\d*\.html$/.test(f)).sort((a, b) => (parseInt(a.slice(8)) || 1) - (parseInt(b.slice(8)) || 1));
const msgs = [];
let lastName = '';
for (const page of pages) {
  const html = readFileSync(join(root, page), 'utf8');
  const parts = html.split(/(?=<div class="message (?:default|service)[^"]*" id="message-?\d+">)/);
  for (const part of parts) {
    const head = part.match(/^<div class="message (default|service)([^"]*)" id="message(-?\d+)">/);
    if (!head || head[1] === 'service' || Number(head[3]) < 0) continue;
    const id = Number(head[3]);
    const joined = head[2].includes('joined');
    // a forwarded message keeps the original author in its own block
    const fwdBlock = divInner(part, 'forwarded body');
    const own = fwdBlock ? part.replace(fwdBlock, '') : part;
    const nameHtml = divInner(own, 'from_name');
    const name = nameHtml !== null ? strip(nameHtml.replace(/<span class="details">.*?<\/span>/s, '')) : joined ? lastName : '';
    if (name) lastName = name;
    const at = parseDate((part.match(/class="pull_right date details" title="([^"]+)"/) || [])[1] || '');
    const scope = fwdBlock || part;
    const textHtml = divInner(scope, 'text') ?? divInner(scope, 'text rich_message');
    const { text, entities } = textHtml ? richText(textHtml) : { text: '', entities: [] };
    const media = scope.match(/<a class="([^"]*(?:photo_wrap|media|video_file_wrap|sticker|animated_wrap)[^"]*)" href="([^"]+)"/);
    let kind = 'text', file = null, extra = {};
    if (media) {
      file = decodeURIComponent(decode(media[2]));
      kind = kindOf(file, media[1]);
      if (kind === 'document') extra = { name: file.split('/').pop() };
      const dur = (scope.match(/class="(?:status details|video_duration)">\s*([\d:]+)\s*</) || [])[1];
      if (dur) extra.dur = dur.split(':').reduce((s, x) => s * 60 + Number(x), 0);
      const t = strip(divInner(scope, 'title bold') || '');
      if (kind === 'audio' && t) extra.title = t;
    }
    const poll = divInner(scope, 'media_poll');
    if (poll) {
      kind = 'poll';
      const q = strip(divInner(poll, 'question bold') || '');
      const options = [...poll.matchAll(/<div class="answer">([\s\S]*?)<\/div>/g)].map((x) => strip(x[1]).replace(/^-\s*/, '').replace(/\s*—.*$/, ''));
      extra = { options, anonymous: /anonymous/i.test(poll) };
      msgs.push({ id, name, at, kind, text: q, entities: [], extra });
      continue;
    }
    if (kind === 'sticker_tgs') { kind = 'sticker'; file = null; }
    const replyTo = Number((part.match(/href="(?:messages\d*\.html)?#go_to_message(\d+)"/) || [])[1]) || 0;
    const reacts = [...part.matchAll(/<span class="reaction">[\s\S]*?<span class="emoji">\s*([^<]+?)\s*<\/span>[\s\S]*?<span class="count">\s*(\d+)\s*<\/span>/g)]
      .map((x) => ({ e: x[1], n: Number(x[2]) }));
    const fwd = fwdBlock ? strip((divInner(fwdBlock, 'from_name') || '').replace(/<span class="details">.*?<\/span>/s, '')) : '';
    if (!text && kind === 'text') continue;
    msgs.push({ id, name, at, kind, text, entities, extra, file, replyTo, reacts, fwd });
  }
}

// replies: who and what was answered
const byId = new Map(msgs.map((m) => [m.id, m]));
const SHORT = { photo: 'Фото', voice: 'Голосовое', video_note: 'Кружок', video: 'Видео', animation: 'GIF', audio: 'Аудио', sticker: 'Стикер', document: 'Файл', poll: 'Опрос' };
for (const m of msgs) {
  const r = byId.get(m.replyTo);
  if (r) { m.replyName = r.name; m.replyText = (r.text || SHORT[r.kind] || '').slice(0, 140); }
  else if (m.replyTo) { m.replyName = 'Сообщение'; m.replyText = ''; }
}

const kinds = msgs.reduce((o, m) => ((o[m.kind] = (o[m.kind] || 0) + 1), o), {});
const people = new Set(msgs.map((m) => m.name));
console.log(`Сообщений: ${msgs.length}, авторов: ${people.size}, с ответами: ${msgs.filter((m) => m.replyTo).length}, с реакциями: ${msgs.filter((m) => m.reacts?.length).length}`);
console.log('По типам:', kinds);
if (msgs.length) console.log(`С ${new Date(msgs[0].at).toLocaleString('ru-RU')} по ${new Date(msgs[msgs.length - 1].at).toLocaleString('ru-RU')}`);

if (dry) {
  const sample = msgs.filter((m) => m.entities.length).slice(0, 2).concat(msgs.filter((m) => m.replyTo).slice(0, 1));
  console.log(JSON.stringify(sample.map((m) => ({ ...m, text: m.text.slice(0, 80) + (m.text.length > 80 ? '…' : ''), entities: m.entities.slice(0, 4) })), null, 1));
  rmSync(work, { recursive: true, force: true });
  process.exit(0);
}

// ---------- send text and structure in batches
const send = async (path, body, init = {}) => {
  for (let tryN = 0; tryN < 4; tryN++) {
    const r = await fetch(`${APP}${path}${path.includes('?') ? '&' : '?'}key=${KEY}`, { method: 'POST', ...init, body });
    if (r.status !== 429 && r.status < 500) return r.json();
    await new Promise((s) => setTimeout(s, 3000 * (tryN + 1)));
  }
  return { error: 'failed' };
};
let saved = 0;
for (let i = 0; i < msgs.length; i += 100) {
  const batch = msgs.slice(i, i + 100).map(({ file, ...m }) => m);
  const r = await send('/api/import-chat', JSON.stringify({ items: batch }), { headers: { 'content-type': 'application/json' } });
  saved += r.saved || 0;

}
console.log(`\nДобавлено новых: ${saved}`);

// ---------- media
if (noMedia) { rmSync(work, { recursive: true, force: true }); process.exit(0); }
const withMedia = msgs.filter((m) => ['photo', 'voice', 'video_note', 'video', 'animation', 'audio', 'sticker'].includes(m.kind));
const report = { forwarded: 0, uploaded: 0, tooBig: 0, missing: 0, failed: 0 };
for (const [n, m] of withMedia.entries()) {
  if (n % 25 === 0) console.log(`Файлы: ${n}/${withMedia.length}`, report);
  let r = await send(`/api/chat-file?id=${m.id}&kind=${m.kind}`, '');
  if (r.ok) { report.forwarded++; continue; }
  const path = m.file && join(root, m.file);
  if (!path || !existsSync(path)) { report.missing++; continue; }
  if (statSync(path).size > LIMIT) { report.tooBig++; continue; }
  r = await send(`/api/chat-file?id=${m.id}&kind=${m.kind}&name=${encodeURIComponent(path.split('/').pop())}`, readFileSync(path));
  if (r.ok) report.uploaded++; else report.failed++;
  await new Promise((s) => setTimeout(s, 700)); // Telegram allows about one message a second per chat
}
console.log('\nФайлы:', report);
rmSync(work, { recursive: true, force: true });
