import { HttpError, json, type Env } from './env';
import { authenticate, media, memberRoutes } from './api';
import { adminRoutes } from './admin';
import { backfillMedia, handleUpdate, sendReminders, setup } from './bot';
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
