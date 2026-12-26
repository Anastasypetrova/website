/**
 * OpenAI does both halves of the work: speech to text, then text to posts.
 * One key for both, the same key the site's forms already use.
 */
import type { Config } from './env';
import { CHECK_SYSTEM, checkUser, MAX_CHARS, MAX_PARTS, MIN_PARTS, TRANSCRIBE_HINT, WRITER_SYSTEM, writerUser, type WriterInput } from './prompt';
import { aiTells, noDashes } from './style';

/**
 * Raised when retrying cannot help: a wrong key, a model the key has no access
 * to, no money on the account. The run stops and Anastasia is told, instead of
 * every voice message in the queue failing one by one for the same reason.
 */
export class SetupError extends Error {}

async function check(res: Response, what: string): Promise<void> {
  if (res.ok) return;
  const body = (await res.text()).slice(0, 400);
  const msg = `${what}: OpenAI ${res.status} ${body}`;
  if ([401, 403, 404].includes(res.status) || /insufficient_quota|model_not_found/.test(body)) throw new SetupError(msg);
  throw new Error(msg);
}

export async function transcribe(cfg: Config, audio: ArrayBuffer): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/ogg' }), 'voice.ogg');
  form.append('model', cfg.transcribeModel);
  form.append('language', 'ru');
  form.append('prompt', TRANSCRIBE_HINT);
  form.append('response_format', 'json');
  const res = await fetch(`${cfg.openaiApi}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.openaiKey}` },
    body: form,
  });
  await check(res, 'Расшифровка');
  const data = (await res.json()) as { text?: string };
  return (data.text ?? '').trim();
}

export interface Draft {
  suitable: boolean;
  reason: string;
  title: string;
  /** The voice message stated as one clean, clear thought: what she reads on /bank. */
  thought: string;
  posts: string[];
}

async function ask(cfg: Config, messages: { role: string; content: string }[], what = 'Написание поста'): Promise<string> {
  const res = await fetch(`${cfg.openaiApi}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.openaiKey}`, 'content-type': 'application/json' },
    // No temperature: newer reasoning models reject anything but the default.
    body: JSON.stringify({ model: cfg.writerModel, response_format: { type: 'json_object' }, messages }),
  });
  await check(res, what);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? '';
}

function parse(raw: string): Draft {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error('Модель ответила не JSON: ' + raw.slice(0, 200));
  }
  const posts = Array.isArray(obj.posts) ? obj.posts.map((p) => tidy(String(p))).filter(Boolean) : [];
  return {
    suitable: obj.suitable === true,
    reason: String(obj.reason ?? '').trim(),
    title: String(obj.title ?? '').trim(),
    thought: noDashes(tidy(String(obj.thought ?? ''))),
    posts,
  };
}

/** What is wrong with a chain, in words the model can act on; '' if nothing. */
export function problems(posts: string[]): string {
  const issues: string[] = [];
  if (posts.length < MIN_PARTS || posts.length > MAX_PARTS) {
    issues.push(`в цепочке ${posts.length} постов, а нужно от ${MIN_PARTS} до ${MAX_PARTS}`);
  }
  posts.forEach((p, i) => {
    if (p.length > MAX_CHARS) issues.push(`пост ${i + 1} длиной ${p.length} знаков, а можно не больше ${MAX_CHARS}`);
  });
  return issues.join('; ');
}

type Message = { role: string; content: string };

/**
 * Turns a transcript into a clean thought and a chain, or says it holds no
 * finished thought. The chain then goes through finish(): one pass to remove
 * what gives it away as written by a model, one to fix the length, and the
 * dash guard. Last comes the meaning check: where the text says something she
 * did not, the writer gets one try to put her meaning back. A text that still
 * distorts her thought is never queued: a new voice message is skipped, a
 * rewrite she asked for fails and the old text stays.
 */
export async function write(cfg: Config, input: WriterInput, previous?: string[]): Promise<Draft> {
  const messages: Message[] = [
    { role: 'system', content: WRITER_SYSTEM },
    { role: 'user', content: writerUser(input, previous) },
  ];
  const raw = await ask(cfg, messages);
  const draft = parse(raw);
  if (previous?.length) draft.suitable = true; // a rewrite is never a verdict on the voice message
  if (!draft.suitable) return { ...draft, thought: '', posts: [] };
  let posts = await finish(cfg, messages, raw, draft.posts, input.transcript);
  let thought = draft.thought || posts.join('\n\n');
  let issues = await checkMeaning(cfg, input, thought, posts);
  if (issues) {
    const current = JSON.stringify({ suitable: true, reason: draft.reason, title: draft.title, thought, posts });
    const repair: Message[] = [
      ...messages,
      { role: 'assistant', content: current },
      {
        role: 'user',
        content:
          `Проверка смысла нашла, где мысль искажена: ${issues}. ` +
          'Исправь эти места: верни её смысл, как в голосовом. Ничего не добавляй, остальное не трогай, текст остаётся чистым и простым. ' +
          'Ответ: тот же JSON, thought и posts целиком.',
      },
    ];
    const again = await ask(cfg, repair);
    const fixed = parse(again);
    if (fixed.posts.length) {
      posts = await finish(cfg, repair, again, fixed.posts, input.transcript);
      thought = fixed.thought || posts.join('\n\n');
      issues = await checkMeaning(cfg, input, thought, posts);
    }
  }
  if (issues) {
    const why = 'не получилось передать мысль без искажений: ' + issues;
    if (previous?.length) throw new Error(why);
    return { ...draft, suitable: false, reason: why.slice(0, 400), thought: '', posts: [] };
  }
  return { ...draft, thought, posts };
}

/**
 * Where the text says something she did not, in words the writer can act on;
 * '' if her meaning is intact.
 */
export async function checkMeaning(cfg: Config, input: WriterInput, thought: string, posts: string[]): Promise<string> {
  const raw = await ask(
    cfg,
    [
      { role: 'system', content: CHECK_SYSTEM },
      { role: 'user', content: checkUser(input, thought, posts) },
    ],
    'Проверка смысла',
  );
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error('Проверка смысла ответила не JSON: ' + raw.slice(0, 200));
  }
  if (obj.ok === true) return '';
  const list = (Array.isArray(obj.issues) ? obj.issues : []).map((i) => {
    if (typeof i === 'string') return i.trim();
    const { text, problem } = (i ?? {}) as { text?: unknown; problem?: unknown };
    const where = String(text ?? '').trim().slice(0, 160);
    const what = String(problem ?? '').trim();
    return where ? `«${where}»: ${what}` : what;
  });
  return list.filter(Boolean).join('; ') || 'смысл ушёл от голосового';
}

async function finish(cfg: Config, messages: Message[], raw: string, posts: string[], transcript: string): Promise<string[]> {
  const history = [...messages, { role: 'assistant', content: raw }];
  const tells = aiTells(posts, transcript);
  if (tells) {
    const request = { role: 'user', content: `Это выдаёт текст нейросети, убери: ${tells}. Скажи проще, её словами из расшифровки. Ничего не добавляй. Ответ: тот же JSON.` };
    const again = await ask(cfg, [...history, request]);
    const fixed = parse(again).posts;
    if (fixed.length) {
      posts = fixed;
      history.push(request, { role: 'assistant', content: again });
    }
  }
  const issue = problems(posts);
  if (issue) {
    const again = await ask(cfg, [
      ...history,
      { role: 'user', content: `Исправь: ${issue}. Смысл и слова не меняй, только раздели или сократи. Ответ: тот же JSON.` },
    ]);
    const fixed = parse(again).posts;
    if (fixed.length) posts = fixed;
  }
  posts = packParts(fitParts(posts.map(noDashes)).filter(Boolean));
  if (problems(posts)) throw new Error('Не получилось уложить цепочку в правила Threads: ' + problems(posts));
  return posts;
}

/**
 * Neighbours that fit in one Threads post together become one post, word for
 * word: a thought that fits in one post is never cut into a chain.
 */
export function packParts(posts: string[]): string[] {
  const out: string[] = [];
  for (const post of posts) {
    const joined = out.length ? `${out[out.length - 1]}\n\n${post}` : '';
    if (joined && joined.length <= MAX_CHARS) out[out.length - 1] = joined;
    else out.push(post);
  }
  return out;
}

/** Last resort for pieces that are still too long: cut at sentence ends. */
export function fitParts(posts: string[]): string[] {
  const out: string[] = [];
  for (const post of posts) {
    if (post.length <= MAX_CHARS) {
      out.push(post);
      continue;
    }
    const sentences = post.match(/[^.!?…]+[.!?…]+[)»"]*\s*|[^.!?…]+$/g) ?? [post];
    let current = '';
    for (const s of sentences) {
      if (current && (current + s).trim().length > MAX_CHARS) {
        out.push(current.trim());
        current = '';
      }
      current += s;
    }
    if (current.trim()) out.push(current.trim());
  }
  return out;
}

function tidy(s: string): string {
  return s.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Which of the configured models this key can use — for the setup page. */
export async function listModels(cfg: Config): Promise<string[]> {
  const res = await fetch(`${cfg.openaiApi}/models`, { headers: { authorization: `Bearer ${cfg.openaiKey}` } });
  await check(res, 'Список моделей');
  const data = (await res.json()) as { data?: { id: string }[] };
  return (data.data ?? []).map((m) => m.id);
}
