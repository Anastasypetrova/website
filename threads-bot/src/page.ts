/**
 * The bank: every voice message the bot found, what it made of it and why:
 * the clean thought first, the chain and the raw transcript folded under it.
 * Read-only on purpose — changes go through the bot, where she already is.
 */
import type { Post, Status } from './db';
import { ruDate } from './time';

const LABEL: Record<Status, string> = {
  new: 'разбираю',
  queued: 'в очереди',
  publishing: 'выходит',
  published: 'вышел',
  skipped: 'пропущен',
  rejected: 'убран тобой',
  failed: 'ошибка',
};

const COLOR: Record<Status, string> = {
  new: '#8a8a8a',
  queued: '#2f6f4f',
  publishing: '#b07a1a',
  published: '#1f4f8f',
  skipped: '#8a8a8a',
  rejected: '#9a3b3b',
  failed: '#9a3b3b',
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function bankPage(posts: Post[], channel: string, filter: Status | null, key: string): string {
  const total: Partial<Record<Status, number>> = {};
  for (const p of posts) total[p.status] = (total[p.status] ?? 0) + 1;
  const shown = filter ? posts.filter((p) => p.status === filter) : posts;

  const tabs = [
    `<a href="?key=${key}"${filter ? '' : ' class="on"'}>все · ${posts.length}</a>`,
    ...(Object.keys(LABEL) as Status[])
      .filter((s) => total[s])
      .map((s) => `<a href="?key=${key}&status=${s}"${filter === s ? ' class="on"' : ''}>${LABEL[s]} · ${total[s]}</a>`),
  ].join('');

  const items = shown
    .map((p) => {
      const thought = p.thought ? `<p class="thought">${esc(p.thought)}</p>` : '';
      const parts = p.parts.length
        ? `<details${p.thought ? '' : ' open'}><summary>${p.parts.length === 1 ? 'пост для Threads' : `цепочка для Threads · ${p.parts.length}`}</summary><ol>${p.parts.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>`
        : '';
      const transcript = p.transcript
        ? `<details><summary>расшифровка</summary><p class="tr">${esc(p.transcript)}</p></details>`
        : '';
      const link = p.permalink ? ` · <a href="${esc(p.permalink)}">в Threads</a>` : '';
      return `<article>
  <header>
    <span class="tag" style="background:${COLOR[p.status]}">${LABEL[p.status]}</span>
    <a href="https://t.me/${channel}/${p.id}">${p.posted_at ? ruDate(p.posted_at.slice(0, 10), true) : '#' + p.id}</a>
    · ${Math.floor(p.seconds / 60)}:${String(p.seconds % 60).padStart(2, '0')}${link}
  </header>
  ${p.title ? `<h2>${esc(p.title)}</h2>` : ''}
  ${p.reason ? `<p class="why">${esc(p.reason)}</p>` : ''}
  ${p.error && p.status !== 'published' ? `<p class="err">${esc(p.error)}</p>` : ''}
  ${thought}
  ${parts}
  ${transcript}
</article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Посты для Threads</title>
<style>
  body { font: 16px/1.5 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #222; background: #faf8f5; margin: 0; }
  main { max-width: 720px; margin: 0 auto; padding: 24px 16px 64px; }
  h1 { font-size: 24px; margin: 0 0 16px; }
  nav { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 24px; }
  nav a { padding: 4px 10px; border-radius: 999px; background: #eee9e2; color: #333; text-decoration: none; font-size: 14px; }
  nav a.on { background: #222; color: #fff; }
  article { background: #fff; border-radius: 12px; padding: 16px; margin-bottom: 12px; box-shadow: 0 1px 2px rgba(0,0,0,.05); }
  header { font-size: 14px; color: #666; }
  header a { color: #666; }
  .tag { color: #fff; border-radius: 6px; padding: 1px 8px; margin-right: 6px; font-size: 13px; }
  h2 { font-size: 18px; margin: 8px 0 4px; }
  .why { color: #666; font-style: italic; margin: 4px 0; font-size: 14px; }
  .err { color: #9a3b3b; font-size: 14px; }
  ol { padding-left: 20px; }
  li { white-space: pre-wrap; margin-bottom: 10px; }
  .thought { white-space: pre-wrap; margin: 10px 0; }
  details { font-size: 14px; color: #555; margin-top: 6px; }
  .tr { white-space: pre-wrap; }
</style>
</head>
<body>
<main>
<h1>Посты для Threads</h1>
<nav>${tabs}</nav>
${items || '<p>Пока пусто.</p>'}
</main>
</body>
</html>`;
}
