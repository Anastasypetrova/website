/* Runs the worker against a pretend WhatsApp and a pretend Claude.
   Nothing leaves the machine:  npm test  */
import { build } from 'esbuild';
import { createHmac } from 'node:crypto';
import assert from 'node:assert/strict';

await build({ entryPoints: ['src/index.ts'], bundle: true, format: 'esm', outfile: 'dist/test-bundle.mjs', logLevel: 'silent', conditions: ['worker', 'browser'] });
const worker = (await import('./dist/test-bundle.mjs')).default;

const store = new Map();
const env = {
  CHATS: {
    get: async (k, type) => (store.has(k) ? (type === 'json' ? JSON.parse(store.get(k)) : store.get(k)) : null),
    put: async (k, v) => void store.set(k, v),
  },
  ANTHROPIC_API_KEY: 'test', WA_TOKEN: 'wa', WA_PHONE_ID: '111', WA_APP_SECRET: 'secret',
  WA_VERIFY_TOKEN: 'verify', ADMIN_TOKEN: 'admin', GRAPH_VERSION: 'v23.0',
  TEMPLATE_NAME: 'price_request', TEMPLATE_LANG: 'en', MODEL: 'claude-opus-5-5', MAX_REPLIES: '12', WAIT_SECONDS: '0.05',
};

const sent = [];        // what went to WhatsApp
const asked = [];       // what went to Claude
let claudeSays = 'Thanks! How much is a 2-person Finnish sauna?\nSTATUS: continue';
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  const body = init.body ? JSON.parse(init.body) : input.body ? await input.clone().json() : {};
  if (url.includes('graph.facebook.com')) {
    sent.push(body);
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.out' }] }), { status: 200 });
  }
  if (url.includes('api.anthropic.com')) {
    asked.push(body);
    return new Response(JSON.stringify({
      id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: claudeSays }], usage: { input_tokens: 1, output_tokens: 1 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  throw new Error('unexpected request to ' + url);
};

const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const settle = async () => { await Promise.all(pending.splice(0)); };
const call = (path, init) => worker.fetch(new Request('https://bot.test' + path, init), env, ctx);
const incoming = (from, id, text, sign = true) => {
  const raw = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from, id, type: 'text', text: { body: text } }] } }] }] });
  const sig = 'sha256=' + createHmac('sha256', sign ? 'secret' : 'wrong').update(raw).digest('hex');
  return call('/webhook', { method: 'POST', body: raw, headers: { 'x-hub-signature-256': sig } });
};
const AFIYATH = '971568436883';
let n = 0;
const ok = (name) => console.log('  ✓ ' + name) || n++;

// Meta's address check
assert.equal(await (await call('/webhook?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=42')).text(), '42');
assert.equal((await call('/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42')).status, 403);
ok('адрес подтверждается только с правильным словом');

// the owner's pages are closed without the key
assert.equal((await call('/report')).status, 404);
assert.equal((await call('/start', { method: 'POST' })).status, 404);
ok('без пароля отчёт и рассылка закрыты');

// opening message goes out once
let res = await (await call('/start?key=admin', { method: 'POST', body: JSON.stringify({ only: [AFIYATH] }) })).json();
assert.equal(res.length, 1); assert.equal(res[0].result, 'sent');
assert.equal(sent[0].type, 'template'); assert.equal(sent[0].template.name, 'price_request'); assert.equal(sent[0].to, AFIYATH);
res = await (await call('/start?key=admin', { method: 'POST', body: JSON.stringify({ only: [AFIYATH] }) })).json();
assert.equal(res[0].result, 'already contacted'); assert.equal(sent.length, 1);
ok('первое сообщение уходит один раз');

// a forged delivery is refused
assert.equal((await incoming(AFIYATH, 'x0', 'hi', false)).status, 403); await settle();
assert.equal(asked.length, 0);
ok('чужая подпись не принимается');

// a stranger gets no answer
await incoming('971500000000', 's1', 'hello?'); await settle();
assert.equal(asked.length, 0); assert.equal(sent.length, 1);
ok('номеру не из списка бот не отвечает');

// the company replies, the bot answers with the whole chat in view
await incoming(AFIYATH, 'm1', 'Yes, how can we help?'); await settle();
assert.equal(asked.length, 1);
assert.deepEqual(asked[0].messages.map((m) => m.role), ['user', 'assistant', 'user']);
assert.equal(sent[1].text.body, 'Thanks! How much is a 2-person Finnish sauna?');
assert.ok(!sent[1].text.body.includes('STATUS'));
ok('бот отвечает и не показывает служебную строку');

// the same delivery twice is answered once
await incoming(AFIYATH, 'm1', 'Yes, how can we help?'); await settle();
assert.equal(asked.length, 1);
ok('повторная доставка не даёт второго ответа');

// three quick messages get one answer
await Promise.all([incoming(AFIYATH, 'm2', '2 person is 18,000'), incoming(AFIYATH, 'm3', '4 person 26,000'), incoming(AFIYATH, 'm4', 'AED, with Harvia')]);
await settle();
assert.equal(asked.length, 2); assert.equal(sent.length, 3);
ok('три сообщения подряд — один ответ');

// a question only the owner can answer
claudeSays = 'Let me check with the client and come back to you.\nSTATUS: ask_owner';
await incoming(AFIYATH, 'm5', 'Can we visit the villa tomorrow?'); await settle();
let rep = await (await call('/report?key=admin')).text();
assert.ok(rep.includes('ЖДЁТ ТВОЕГО ОТВЕТА')); assert.ok(rep.includes('18,000'));
ok('вопрос к тебе помечается в отчёте');

// the owner answers, the chat goes on
res = await (await call('/say?key=admin', { method: 'POST', body: JSON.stringify({ wa: AFIYATH, text: 'No visit needed for now, thank you.' }) })).json();
assert.equal(res.ok, true);
rep = await (await call('/report?key=admin')).text();
assert.ok(rep.includes('идёт разговор'));
ok('твой ответ уходит в чат');

// goodbye ends it
claudeSays = 'Thank you, that is all I needed!\nSTATUS: done';
await incoming(AFIYATH, 'm6', '5 years warranty'); await settle();
const before = asked.length;
await incoming(AFIYATH, 'm7', 'ok'); await settle();
assert.equal(asked.length, before);
ok('после прощания бот больше не пишет');

console.log(`\n${n} проверок прошли`);
