import { HttpError, json, type Env } from './env';
import { authenticate, avatarFile, groupFile, media, memberRoutes } from './api';
import { adminRoutes } from './admin';
import { backfillMedia, handleUpdate, importChat, importChatFile, sendReminders, setup } from './bot';
import { serveStatic } from './static';

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    try {
      // Telegram sends updates here. The secret in the path and header keeps strangers out.
      if (path.startsWith('/bot/')) {
        if (!env.WEBHOOK_SECRET || path !== `/bot/${env.WEBHOOK_SECRET}` || req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) {
          return new Response('forbidden', { status: 403 });
        }
        const update = await req.json();
        ctx.waitUntil(handleUpdate(env, update).catch((e) => console.error('update failed', e)));
        return new Response('ok');
      }

      // One-time setup: open https://<app>/api/setup?key=<WEBHOOK_SECRET> in a browser.
      if (path === '/api/setup') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        return json(await setup(env));
      }

      // Pull files of old posts: /api/backfill?key=<WEBHOOK_SECRET>. Forwards into the first admin's chat.
      if (path === '/api/backfill') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        const admin = Number((env.ADMIN_IDS || '').split(',')[0]);
        if (!admin) return json({ error: 'ADMIN_IDS is empty' }, 400);
        return json(await backfillMedia(env, admin, Number(url.searchParams.get('n')) || 20));
      }

      // Old history of the club chat from a Telegram export: scripts/import-chat.mjs
      if (path === '/api/import-chat' || path === '/api/chat-file') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        if (path === '/api/import-chat') return json(await importChat(env, ((await req.json()) as any).items || []));
        return json(await importChatFile(env, Number(url.searchParams.get('id')), url.searchParams.get('kind') || '', url.searchParams.get('name') || '', await req.arrayBuffer()));
      }

      // Posts with sound or video that the app cannot play yet: GET /api/missing?key=<WEBHOOK_SECRET>
      if (path === '/api/missing') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        const r = await env.DB.prepare(
          `SELECT id, title, kind FROM materials WHERE kind IN ('audio','video') AND youtube = ''
             AND (file_id IS NULL OR file_id = '' OR file_size > 20 * 1024 * 1024) ORDER BY id`
        ).all();
        return json(r.results);
      }

      // Attach a smaller copy of a big file to an old post: POST /api/upload?key=<WEBHOOK_SECRET>&id=<post>&name=<file>
      // The bot sends it silently to the first admin, keeps Telegram's file id and deletes the message.
      if (path === '/api/upload' && req.method === 'POST') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        const admin = Number((env.ADMIN_IDS || '').split(',')[0]);
        const id = Number(url.searchParams.get('id'));
        const name = url.searchParams.get('name') || 'audio.m4a';
        const mime = name.endsWith('.ogg') ? 'audio/ogg' : name.endsWith('.mp4') ? 'video/mp4' : 'audio/mp4';
        const form = new FormData();
        form.set('chat_id', String(admin));
        form.set('disable_notification', 'true');
        form.set('document', new File([await req.arrayBuffer()], name, { type: mime }));
        const res = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: form });
        const data = (await res.json()) as { ok: boolean; result?: any; description?: string };
        if (!data.ok) return json({ error: data.description }, 502);
        const m = data.result;
        const f = m.document || m.audio || m.voice;
        await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/deleteMessage`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: admin, message_id: m.message_id })
        });
        await env.DB.prepare('UPDATE materials SET file_id = ?, file_size = ?, mime = ? WHERE id = ?').bind(f.file_id, f.file_size, mime, id).run();
        return json({ id, file_size: f.file_size, mime });
      }

      const av = path.match(/^\/api\/avatar\/(\d+)$/);
      if (av && req.method === 'GET') return await avatarFile(env, req, Number(av[1]));

      const gf = path.match(/^\/api\/gfile\/(\d+)$/);
      if (gf && req.method === 'GET') return await groupFile(env, req, Number(gf[1]));

      const mm = path.match(/^\/api\/media\/(\d+)$/);
      if (mm && req.method === 'GET') return await media(env, req, Number(mm[1]));

      if (path.startsWith('/api/')) {
        const s = await authenticate(env, req);
        const res = (await adminRoutes(env, req, path, s)) || (await memberRoutes(env, req, path, s));
        return res || json({ error: 'Не найдено' }, 404);
      }

      return serveStatic(req);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Что-то пошло не так. Попробуй ещё раз' }, 500);
    }
  },

  async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sendReminders(env).then((r) => console.log('reminders', r)));
  }
} satisfies ExportedHandler<Env>;
