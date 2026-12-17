/**
 * Turns Anastasia's voice messages from the Telegram channel «Энергия и
 * состояние» into Threads chains, one a day at 19:00 Moscow time.
 *
 *   every 15 min — see flow.ts: publish, find, transcribe, write, preview
 *   GET  /        — version, settings and the length of every secret
 *   GET  /setup   — connects the Telegram bot and checks every service once
 *   POST /telegram — Telegram's webhook: her buttons, replies and commands
 *   GET  /bank    — every post and transcript, with the key the bot gives her
 */
import { config, derivedKey, VERSION, type Env } from './env';
import { ensureSchema, listPosts, setState, type Status } from './db';
import { handleUpdate } from './bot';
import { tick } from './flow';
import { listModels } from './openai';
import { currentToken, me, publishingQuota } from './threads';
import { tg } from './telegram';
import { fetchAfter } from './channel';
import { bankPage } from './page';

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const cfg = config(env);

    if (url.pathname === '/telegram' && request.method === 'POST') {
      const expected = await derivedKey(cfg, 'webhook');
      if (request.headers.get('x-telegram-bot-api-secret-token') !== expected) return text('forbidden', 403);
      const update = await request.json().catch(() => null);
      if (!update) return text('bad request', 400);
      try {
        await handleUpdate(env, update as never, url.origin, (p) => ctx.waitUntil(p));
      } catch (e) {
        // Answer 200 anyway: a non-200 makes Telegram resend the same update
        // over and over, and the press would be acted on twice.
        console.error('update', e);
      }
      return text('ok');
    }

    if (url.pathname === '/bank') {
      if (!cfg.botToken || url.searchParams.get('key') !== (await derivedKey(cfg, 'bank'))) return text('not found', 404);
      await ensureSchema(env.DB);
      const status = url.searchParams.get('status') as Status | null;
      const html = bankPage(await listPosts(env.DB), cfg.channel, status, url.searchParams.get('key') ?? '');
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }

    if (url.pathname === '/setup') return text(await setup(env, url.origin));

    if (url.pathname === '/') {
      const len = (v: string | undefined) => (v ?? '').trim().length;
      return text(
        JSON.stringify(
          {
            service: 'samadhi-threads',
            version: VERSION,
            channel: cfg.channel,
            publish: `${cfg.publishTime} ${cfg.timezone}`,
            models: { transcribe: cfg.transcribeModel, writer: cfg.writerModel },
            database: env.DB ? 'подключена' : 'НЕТ — добавь привязку D1 с именем DB',
            owner: cfg.ownerChatId ? 'задан' : 'не задан — напиши боту /start',
            // Lengths, not values: a clipped paste shows up as a wrong number.
            secrets: {
              OPENAI_API_KEY: len(env.OPENAI_API_KEY),
              TELEGRAM_BOT_TOKEN: len(env.TELEGRAM_BOT_TOKEN),
              THREADS_TOKEN: len(env.THREADS_TOKEN),
              THREADS_APP_SECRET: len(env.THREADS_APP_SECRET),
            },
            next: 'открой /setup, чтобы подключить бота и проверить все сервисы',
          },
          null,
          2,
        ),
      );
    }

    return text('not found', 404);
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(tick(env, new Date(event.scheduledTime)));
  },
};

/**
 * One page that does the wiring and says, line by line, what works. Safe to
 * open any number of times by anyone: it only ever points the bot's webhook
 * at this same Worker, and shows nothing secret.
 */
async function setup(env: Env, origin: string): Promise<string> {
  const cfg = config(env);
  const out: string[] = ['Проверка бота для Threads', ''];
  const line = (ok: boolean, msg: string) => out.push(`${ok ? '✅' : '❌'} ${msg}`);

  if (!env.DB) {
    line(false, 'База не подключена: Settings → Bindings → Add → D1 database, имя переменной DB.');
  } else {
    await ensureSchema(env.DB);
    await setState(env.DB, 'origin', origin);
    line(true, 'База подключена');
  }

  if (!cfg.botToken) {
    line(false, 'Нет TELEGRAM_BOT_TOKEN — токен бота от @BotFather.');
  } else {
    try {
      const bot = await tg(cfg, 'getMe', {});
      await tg(cfg, 'setWebhook', {
        url: `${origin}/telegram`,
        secret_token: await derivedKey(cfg, 'webhook'),
        allowed_updates: ['message', 'callback_query'],
        drop_pending_updates: true,
      });
      line(true, `Telegram-бот @${bot.username} подключён`);
    } catch (e) {
      line(false, `Telegram: ${(e as Error).message}. Проверь TELEGRAM_BOT_TOKEN.`);
    }
  }

  line(!!cfg.ownerChatId, cfg.ownerChatId
    ? 'Твой Telegram ID задан'
    : 'Нет OWNER_CHAT_ID. Напиши своему боту /start — он ответит твоим ID. Впиши его в секрет OWNER_CHAT_ID. Пока его нет, ничего не публикуется.');

  if (!cfg.openaiKey) {
    line(false, 'Нет OPENAI_API_KEY.');
  } else {
    try {
      const models = await listModels(cfg);
      for (const [role, model] of [['расшифровки', cfg.transcribeModel], ['постов', cfg.writerModel]]) {
        line(models.includes(model), models.includes(model)
          ? `OpenAI: модель для ${role} ${model} доступна`
          : `OpenAI: модели ${model} нет у этого ключа. Доступны, например: ${models.filter((m) => /^(gpt|whisper)/.test(m)).slice(0, 12).join(', ')}`);
      }
    } catch (e) {
      line(false, `OpenAI: ${(e as Error).message}`);
    }
  }

  if (!cfg.threadsToken) {
    line(false, 'Нет THREADS_TOKEN — токен из кабинета Meta (шаг про Threads в инструкции).');
  } else {
    try {
      const token = env.DB ? await currentToken(env.DB, cfg) : cfg.threadsToken;
      const user = await me(cfg, token);
      line(true, `Threads: аккаунт @${user.username}`);
      try {
        const quota = await publishingQuota(cfg, token, user.id);
        line(true, `Threads: публиковать можно (за сутки использовано ${quota.used} из ${quota.total})`);
      } catch (e) {
        line(false, `Threads не даёт публиковать. ${(e as Error).message}`);
      }
    } catch (e) {
      line(false, `Threads: ${(e as Error).message}`);
    }
  }

  try {
    const posts = await fetchAfter(cfg.channel, 1);
    line(posts.length > 0, posts.length ? `Канал t.me/${cfg.channel} читается` : `Канал t.me/${cfg.channel} пустой или закрытый`);
  } catch (e) {
    line(false, `Канал: ${(e as Error).message}`);
  }

  out.push('', 'Если везде ✅ — больше ничего делать не нужно. Бот начнёт разбирать голосовые в течение 15 минут.');
  return out.join('\n');
}
