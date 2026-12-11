/**
 * Reads the public channel the way a browser does, from t.me/s/<channel>.
 *
 * No Telegram account, bot admin rights or API keys are needed for that, and
 * it reaches the whole archive — a bot added to the channel would only see
 * posts made after it joined. The page gives every voice message's audio file
 * as a direct link that works for a while; it is fetched straight away.
 */

export interface ChannelPost {
  id: number;
  /** ISO timestamp. */
  date: string;
  /** Text of the post, or the caption under a voice message. */
  text: string;
  /** Text of the post this one answers, when it is a reply. */
  replyTo: string;
  voice: { url: string; seconds: number } | null;
  /** Name shown in "Forwarded from …", or '' for her own post. */
  forwardedFrom: string;
}

const UA = 'Mozilla/5.0 (compatible; samadhi-threads/1.0)';

export async function fetchAfter(channel: string, after: number): Promise<ChannelPost[]> {
  // ?after=0 would mean "no cursor" to Telegram and return the newest page.
  const res = await fetch(`https://t.me/s/${channel}?after=${Math.max(1, after)}`, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`t.me ${res.status}`);
  return parsePage(await res.text(), channel).filter((p) => p.id > after);
}

/** One post on its own, for a fresh audio link at the moment it is needed. */
export async function fetchPost(channel: string, id: number): Promise<ChannelPost | null> {
  const res = await fetch(`https://t.me/${channel}/${id}?embed=1&mode=tme`, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`t.me ${res.status}`);
  return parsePage(await res.text(), channel).find((p) => p.id === id) ?? null;
}

export function parsePage(html: string, channel: string): ChannelPost[] {
  const marker = new RegExp(`data-post="${escapeRe(channel)}/(\\d+)"`, 'gi');
  const starts: { id: number; at: number }[] = [];
  for (const m of html.matchAll(marker)) starts.push({ id: Number(m[1]), at: m.index ?? 0 });

  const posts: ChannelPost[] = [];
  starts.forEach((s, i) => {
    const chunk = html.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : html.length);

    // The reply quote carries its own text block; take it out first so it is
    // not mistaken for the post's own text.
    let replyTo = '';
    const reply = chunk.match(/<a class="tgme_widget_message_reply[\s\S]*?<\/a>/);
    let body = chunk;
    if (reply) {
      const quoted = reply[0].match(/js-message_reply_text[^>]*>([\s\S]*?)<\/div>/);
      replyTo = quoted ? toText(quoted[1]) : '';
      body = chunk.replace(reply[0], '');
    }

    const text = body.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const audio = body.match(/<audio[^>]*class="[^"]*tgme_widget_message_voice[^"]*"[^>]*src="([^"]+)"/)
      ?? body.match(/<audio[^>]*src="([^"]+)"[^>]*class="[^"]*tgme_widget_message_voice/);
    const duration = body.match(/tgme_widget_message_voice_duration[^>]*>\s*([\d:]+)/);
    const date = body.match(/<time[^>]*datetime="([^"]+)"/);

    posts.push({
      id: s.id,
      date: date ? date[1] : '',
      text: text ? toText(text[1]) : '',
      replyTo,
      voice: audio ? { url: decode(audio[1]), seconds: duration ? toSeconds(duration[1]) : 0 } : null,
      forwardedFrom: forwardedFrom(body),
    });
  });
  return posts;
}

function forwardedFrom(body: string): string {
  const m = body.match(/<div class="tgme_widget_message_forwarded_from[^"]*"[^>]*>([\s\S]*?)<\/div>/);
  if (!m) return '';
  return toText(m[1]).replace(/^Forwarded from\s*/i, '').trim() || '?';
}

/**
 * Forwards in the channel are mostly her own voice from her club or chat; a
 * few are other people's. Only her own may become posts under her name.
 */
export function isOwnSource(name: string, own: string[]): boolean {
  if (!name) return true;
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  return own.some((o) => norm(o) === norm(name));
}

function toSeconds(value: string): number {
  return value.split(':').reduce((sum, part) => sum * 60 + Number(part || 0), 0);
}

function toText(html: string): string {
  return decode(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<i class="emoji"[^>]*>(?:<b>)?([\s\S]*?)(?:<\/b>)?<\/i>/g, '$1')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
