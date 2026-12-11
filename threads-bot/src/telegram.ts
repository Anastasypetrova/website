/**
 * The Telegram side: a private bot that only talks to Anastasia. It shows her
 * the next post before it goes out, takes «Переписать» and «Не публиковать»,
 * and takes a corrected piece when she replies to it.
 */
import type { Config } from './env';

export interface Button {
  text: string;
  callback_data: string;
}

type Json = Record<string, unknown>;

export async function tg(cfg: Config, method: string, body: Json): Promise<Json> {
  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: Json; description?: string };
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data.result ?? {};
}

export async function send(cfg: Config, chatId: string | number, html: string, buttons?: Button[][]): Promise<number> {
  const result = await tg(cfg, 'sendMessage', {
    chat_id: chatId,
    text: html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });
  return Number(result.message_id);
}

export async function dropButtons(cfg: Config, chatId: string | number, messageId: number): Promise<void> {
  try {
    await tg(cfg, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  } catch {
    /* the message may be too old to edit; nothing depends on it */
  }
}

export async function answerButton(cfg: Config, callbackId: string, text: string): Promise<void> {
  try {
    await tg(cfg, 'answerCallbackQuery', { callback_query_id: callbackId, text });
  } catch {
    /* only the little toast is lost */
  }
}

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
