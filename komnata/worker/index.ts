import { HttpError, json, type Env } from './env';
import { authenticate, media, memberRoutes } from './api';
import { adminRoutes } from './admin';
import { handleUpdate, importRoute, release, sendReminders, setup } from './bot';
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

      // The opposite of setup: gives the bot back to another program (the old bot on Amvera).
      if (path === '/api/release') {
        if (!env.WEBHOOK_SECRET || url.searchParams.get('key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        return json(await release(env));
      }

      // First fill of audio: scripts/upload-audio.mjs. Header x-upload-key = WEBHOOK_SECRET.
      if (path.startsWith('/api/import')) {
        if (!env.WEBHOOK_SECRET || req.headers.get('x-upload-key') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
        return await importRoute(env, req, url);
      }

      const mm = path.match(/^\/api\/media\/([\w-]+)$/);
      if (mm && req.method === 'GET') return await media(env, req, mm[1]);

      if (path.startsWith('/api/')) {
        const s = await authenticate(env, req);
        const res = (await adminRoutes(env, req, path, s)) || (await memberRoutes(env, req, path, s));
        return res || json({ error: 'Не найдено' }, 404);
      }

      return serveStatic(req);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, code: e.code, ...(e.code === 'locked' ? { subscribe: env.SUBSCRIBE_URL } : {}) }, e.status);
      console.error(e);
      return json({ error: 'Что-то пошло не так. Попробуй ещё раз' }, 500);
    }
  },

  async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sendReminders(env).then((r) => console.log('reminders', r)));
  }
} satisfies ExportedHandler<Env>;
