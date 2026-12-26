// src/env.ts
var VERSION = "2026-12-26";
var DEFAULTS = {
  CHANNEL: "into_samadhi",
  PUBLISH_TIME: "19:00",
  TIMEZONE: "Europe/Moscow",
  TRANSCRIBE_MODEL: "gpt-4o-transcribe",
  WRITER_MODEL: "gpt-4.1",
  BATCH: "4",
  MIN_SECONDS: "25",
  OWN_SOURCES: "Samadhi Club, Anastasia Petrova, Энергия и состояние, Чат💬 Энергия и Состояние",
  THREADS_API: "https://graph.threads.net",
  OPENAI_API: "https://api.openai.com/v1"
};
function config(env) {
  const clean = (value) => (value ?? "").trim();
  const pick = (key) => clean(env[key]) || DEFAULTS[key];
  const publishTime = /^\d{1,2}:\d{2}$/.test(pick("PUBLISH_TIME")) ? pick("PUBLISH_TIME") : DEFAULTS.PUBLISH_TIME;
  const [h, m] = publishTime.split(":").map(Number);
  const num = (key) => {
    const n = Number(pick(key));
    return Number.isFinite(n) && n >= 0 ? n : Number(DEFAULTS[key]);
  };
  return {
    openaiKey: clean(env.OPENAI_API_KEY),
    botToken: clean(env.TELEGRAM_BOT_TOKEN),
    ownerChatId: clean(env.OWNER_CHAT_ID),
    threadsToken: clean(env.THREADS_TOKEN),
    threadsAppSecret: clean(env.THREADS_APP_SECRET),
    channel: pick("CHANNEL").replace(/^@/, ""),
    publishMinutes: h * 60 + m,
    publishTime,
    timezone: pick("TIMEZONE"),
    transcribeModel: pick("TRANSCRIBE_MODEL"),
    writerModel: pick("WRITER_MODEL"),
    batch: Math.max(1, Math.min(8, num("BATCH"))),
    minSeconds: num("MIN_SECONDS"),
    ownSources: pick("OWN_SOURCES").split(",").map((x) => x.trim()).filter(Boolean),
    threadsApi: pick("THREADS_API").replace(/\/+$/, ""),
    openaiApi: pick("OPENAI_API").replace(/\/+$/, "")
  };
}
async function derivedKey(cfg, purpose) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(cfg.botToken), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode("samadhi-threads:" + purpose)));
  return [...sig.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function fingerprint(value) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// src/db.ts
var SCHEMA = [
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    posted_at TEXT NOT NULL DEFAULT '',
    seconds INTEGER NOT NULL DEFAULT 0,
    caption TEXT NOT NULL DEFAULT '',
    context TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    transcript TEXT,
    reason TEXT,
    title TEXT,
    parts TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 0,
    threads_ids TEXT NOT NULL DEFAULT '[]',
    permalink TEXT,
    published_at TEXT,
    tries INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    updated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS posts_status ON posts (status, id)`,
  `CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT)`,
  // Which Telegram message shows which piece of which post, so that replying
  // to a piece can correct exactly that piece.
  `CREATE TABLE IF NOT EXISTS previews (
    message_id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL,
    part INTEGER NOT NULL,
    version INTEGER NOT NULL
  )`
];
var ready = /* @__PURE__ */ new WeakSet();
var ADDED_COLUMNS = ["ALTER TABLE posts ADD COLUMN thought TEXT"];
async function ensureSchema(db) {
  if (ready.has(db)) return;
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  for (const sql of ADDED_COLUMNS) {
    try {
      await db.prepare(sql).run();
    } catch {
    }
  }
  ready.add(db);
}
function toPost(row) {
  const list = (v) => {
    try {
      const parsed = JSON.parse(String(v ?? "[]"));
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  };
  return {
    id: Number(row.id),
    posted_at: String(row.posted_at ?? ""),
    seconds: Number(row.seconds ?? 0),
    caption: String(row.caption ?? ""),
    context: String(row.context ?? ""),
    status: String(row.status),
    transcript: row.transcript ?? null,
    thought: row.thought ?? null,
    reason: row.reason ?? null,
    title: row.title ?? null,
    parts: list(row.parts),
    version: Number(row.version ?? 0),
    threads_ids: list(row.threads_ids),
    permalink: row.permalink ?? null,
    published_at: row.published_at ?? null,
    tries: Number(row.tries ?? 0),
    error: row.error ?? null
  };
}
async function getPost(db, id) {
  const row = await db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
  return row ? toPost(row) : null;
}
async function listPosts(db, status) {
  const stmt = status ? db.prepare("SELECT * FROM posts WHERE status = ? ORDER BY id").bind(status) : db.prepare("SELECT * FROM posts ORDER BY id");
  const { results } = await stmt.all();
  return results.map(toPost);
}
async function pendingWork(db, limit) {
  const { results } = await db.prepare(`SELECT * FROM posts WHERE status = 'new' ORDER BY id LIMIT ?`).bind(limit).all();
  return results.map(toPost);
}
async function reworkCandidates(db, styleVersion, limit, firstId) {
  const { results } = await db.prepare(
    `SELECT p.* FROM posts p LEFT JOIN state s ON s.key = 'style:' || p.id
       WHERE p.status IN ('queued', 'skipped') AND p.transcript IS NOT NULL AND length(p.transcript) >= 80
         AND COALESCE(CAST(s.value AS INTEGER), 0) < ?
       ORDER BY (p.id = ?) DESC, p.id LIMIT ?`
  ).bind(styleVersion, firstId, limit).all();
  return results.map(toPost);
}
async function nextQueued(db) {
  const row = await db.prepare(`SELECT * FROM posts WHERE status = 'queued' ORDER BY id LIMIT 1`).first();
  return row ? toPost(row) : null;
}
async function counts(db) {
  const { results } = await db.prepare("SELECT status, COUNT(*) AS n FROM posts GROUP BY status").all();
  const out = { new: 0, queued: 0, publishing: 0, published: 0, skipped: 0, rejected: 0, failed: 0 };
  for (const r of results) out[String(r.status)] = Number(r.n);
  return out;
}
async function insertFound(db, rows) {
  if (!rows.length) return;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  await db.batch(
    rows.map(
      (r) => db.prepare(
        `INSERT OR IGNORE INTO posts (id, posted_at, seconds, caption, context, status, reason, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(r.id, r.posted_at, r.seconds, r.caption, r.context, r.status, r.reason ?? null, now)
    )
  );
}
async function updatePost(db, id, patch) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  const values = keys.map((k) => {
    const v = patch[k];
    return Array.isArray(v) ? JSON.stringify(v) : v ?? null;
  });
  await db.prepare(`UPDATE posts SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).bind(...values, (/* @__PURE__ */ new Date()).toISOString(), id).run();
}
async function setParts(db, list) {
  if (!list.length) return;
  await db.batch(list.map((p) => db.prepare("UPDATE posts SET parts = ?, version = ? WHERE id = ?").bind(JSON.stringify(p.parts), p.version, p.id)));
}
async function getState(db, key) {
  const row = await db.prepare("SELECT value FROM state WHERE key = ?").bind(key).first();
  return row ? row.value ?? null : null;
}
async function setState(db, key, value) {
  if (value === null) {
    await db.prepare("DELETE FROM state WHERE key = ?").bind(key).run();
    return;
  }
  await db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(key, String(value)).run();
}
async function acquireLock(db, now, holdMs) {
  await db.prepare(`INSERT OR IGNORE INTO state (key, value) VALUES ('lock', '0')`).run();
  const res = await db.prepare(`UPDATE state SET value = ? WHERE key = 'lock' AND CAST(value AS INTEGER) < ?`).bind(String(now + holdMs), now).run();
  return (res.meta?.changes ?? 0) > 0;
}
async function releaseLock(db) {
  await setState(db, "lock", "0");
}
async function rememberPreview(db, messageId, postId, part, version) {
  await db.prepare("INSERT OR REPLACE INTO previews (message_id, post_id, part, version) VALUES (?, ?, ?, ?)").bind(messageId, postId, part, version).run();
}
async function findPreview(db, messageId) {
  const row = await db.prepare("SELECT * FROM previews WHERE message_id = ?").bind(messageId).first();
  return row ? { postId: Number(row.post_id), part: Number(row.part), version: Number(row.version) } : null;
}

// src/channel.ts
var UA = "Mozilla/5.0 (compatible; samadhi-threads/1.0)";
async function fetchAfter(channel, after) {
  const res = await fetch(`https://t.me/s/${channel}?after=${Math.max(1, after)}`, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`t.me ${res.status}`);
  return parsePage(await res.text(), channel).filter((p) => p.id > after);
}
async function fetchPost(channel, id) {
  const res = await fetch(`https://t.me/${channel}/${id}?embed=1&mode=tme`, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`t.me ${res.status}`);
  return parsePage(await res.text(), channel).find((p) => p.id === id) ?? null;
}
function parsePage(html, channel) {
  const marker = new RegExp(`data-post="${escapeRe(channel)}/(\\d+)"`, "gi");
  const starts = [];
  for (const m of html.matchAll(marker)) starts.push({ id: Number(m[1]), at: m.index ?? 0 });
  const posts = [];
  starts.forEach((s, i) => {
    const chunk = html.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : html.length);
    let replyTo = "";
    const reply = chunk.match(/<a class="tgme_widget_message_reply[\s\S]*?<\/a>/);
    let body = chunk;
    if (reply) {
      const quoted = reply[0].match(/js-message_reply_text[^>]*>([\s\S]*?)<\/div>/);
      replyTo = quoted ? toText(quoted[1]) : "";
      body = chunk.replace(reply[0], "");
    }
    const text2 = body.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const audio = body.match(/<audio[^>]*class="[^"]*tgme_widget_message_voice[^"]*"[^>]*src="([^"]+)"/) ?? body.match(/<audio[^>]*src="([^"]+)"[^>]*class="[^"]*tgme_widget_message_voice/);
    const duration = body.match(/tgme_widget_message_voice_duration[^>]*>\s*([\d:]+)/);
    const date = body.match(/<time[^>]*datetime="([^"]+)"/);
    posts.push({
      id: s.id,
      date: date ? date[1] : "",
      text: text2 ? toText(text2[1]) : "",
      replyTo,
      voice: audio ? { url: decode(audio[1]), seconds: duration ? toSeconds(duration[1]) : 0 } : null,
      forwardedFrom: forwardedFrom(body)
    });
  });
  return posts;
}
function forwardedFrom(body) {
  const m = body.match(/<div class="tgme_widget_message_forwarded_from[^"]*"[^>]*>([\s\S]*?)<\/div>/);
  if (!m) return "";
  return toText(m[1]).replace(/^Forwarded from\s*/i, "").trim() || "?";
}
function isOwnSource(name, own) {
  if (!name) return true;
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return own.some((o) => norm(o) === norm(name));
}
function toSeconds(value) {
  return value.split(":").reduce((sum, part) => sum * 60 + Number(part || 0), 0);
}
function toText(html) {
  return decode(
    html.replace(/<br\s*\/?>/gi, "\n").replace(/<i class="emoji"[^>]*>(?:<b>)?([\s\S]*?)(?:<\/b>)?<\/i>/g, "$1").replace(/<[^>]+>/g, "")
  ).replace(/[ \t]+\n/g, "\n").trim();
}
function decode(s) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// src/style.ts
var STYLE_VERSION = 5;
var STYLE_RULES = `
НЕ ИСКАЖАЙ ЕЁ МЫСЛЬ. ЭТО ВАЖНЕЕ ВСЕГО
Чистота нужна, чтобы её мысль было легче понять. Но мысль должна остаться
ровно её. Лучше чуть менее гладко, чем красиво, но не то, что она сказала.
- Каждое утверждение в тексте должно быть в голосовом. Нет в голосовом, нет
  и в тексте.
- Не усиливай и не смягчай. «Иногда» не становится «всегда», «может быть» не
  становится «точно», «мне кажется» не становится «так и есть». И наоборот.
- Её личный опыт не превращай в правило для всех, а общее в личное.
- Не меняй, кто что делает, что чему причина, что хорошо и что плохо. Не
  добавляй «потому что», «поэтому», «значит», если она эту связь не проводила.
- Оговорку, условие или «но», без которых мысль понимается иначе, оставь.
- Не подменяй её мысль похожей известной идеей. Что у неё главное, то
  главное и в тексте.
- Её вывод передай её выводом. Фразу, в которой она сама сформулировала
  мысль, бери почти дословно.
- Если не уверена, что она имела в виду, оставь её формулировку, а не
  угадывай. Если мысль целиком неясна, голосовое не подходит.

ЧИСТАЯ ЧЁТКАЯ МЫСЛЬ
Голосовое это живая речь: мысль ходит кругами, повторяется, обрастает
отступлениями и оговорками. Твоя работа: достать из него одну мысль и
изложить её чисто и чётко. Так, как Анастасия написала бы сама, если бы села
и записала эту мысль текстом.
- Смысл только её. Ничего не добавляй от себя: ни мыслей, ни примеров, ни
  выводов, ни советов.
- Убери всё лишнее: разгон («ну вот, хотела сказать»), одно и то же,
  сказанное несколько раз разными словами, отступления в сторону, оговорки,
  слова-паразиты, «как я уже говорила», обращения к конкретным людям.
- Выстрой мысль так, чтобы её было легко понять: сначала главное, потом
  объяснение, потом её пример, если он был, в конце её вывод, если он был.
- Где её фраза и так понятна, оставь её почти как есть, только почисти от
  мусора. Переписывай только корявые и непонятные устные фразы, и то её
  ключевыми словами и образами, а не синонимами покрасивее.
- Простые слова. Ясные законченные предложения.
- От первого лица. К людям на «вы». «Ребят» можно один раз, если она так
  обращалась.
- Человек, который не слышал голосового, должен понять мысль с первого
  прочтения.

ЖИВОЙ РУССКИЙ, КАК ПИШЕТ ОНА САМА
Текст должен читаться так, будто она сама набрала его в телефоне. Не как
статья, не как перевод с английского и не как пост из чужого аккаунта.
Нейросеть выдаёт не одно слово, а пересказ: её живые фразы заменены
гладкими чужими. Поэтому не пересказывай её своими словами.
- Пиши разговорно, как она говорит, только без мусора. Её живые слова из
  голосового оставляй: «смотрите», «понимаете», «просто», «на самом деле»,
  «вот», «же», «ведь», «вообще», «прям». В меру, не в каждой фразе, и только
  те, что она сама сказала.
- Строй фразы по-русски, как в живой речи. Без калек с английского: «это о
  том, что», «правда в том, что», «и это нормально», «именно поэтому», «вот
  что важно», «многие из нас», «каждый из нас», «когда вы делаете X, вы
  получаете Y».
- Глаголы, а не отглагольные существительные, как у живого человека: «я
  замечаю», а не «происходит осознание»; «когда я злюсь», а не «в момент
  проявления злости».
- Не делай из её мысли афоризм, лозунг или цитату для открытки. Первый пост
  начинается с её живой фразы, а не с красивой формулы.
- Не выглаживай до блеска. Немного разговорности лучше, чем «правильный»
  ровный текст.
- Проверка: прочитай текст её голосом. Если она бы так не сказала, верни её
  слова из расшифровки.

ПРИМЕТЫ ТЕКСТА ОТ НЕЙРОСЕТИ. ИХ БЫТЬ НЕ ДОЛЖНО:
1. Длинное и среднее тире. Ни одного. Вместо тире точка, запятая или
   двоеточие, или перестрой фразу. «Тревога это ум» или «Тревога. Это ум».
2. Концовка, которой не было в голосовом: совет, мораль, призыв.
   «Попробуйте посмотреть на это под другим углом», «Позвольте себе»,
   «Подумайте об этом», «Задумайтесь». Последний пост кончается её последней
   мыслью из голосового.
3. Вопросы-подводки: «Вы когда-нибудь замечали?», «Задумывались ли вы?»,
   «Знаете, что самое интересное?»
4. Книжные и «красивые» слова, которых она не говорила: «по-настоящему»,
   «словно», «перемены», «выйти за пределы», «истинный», «глубинный»,
   «пространство», «гармония», «трансформация», «иллюзорный», «ключ к».
5. Канцелярит и лекторский тон: «является», «данный», «в рамках»,
   «стоит отметить», «важно понимать», «давайте разберёмся», «главное:».
6. Приёмы ради эффекта: «это не про X, это про Y», «Это не X. Это Y.»,
   «не X, а Y», перечисления по три, зеркальные фразы, абзацы одной длины.
7. Многоточия и восклицательные знаки, которых не было в её речи.
8. Пафос и эзотерика поверх её слов: «вселенная», «исцеление», «вибрации»,
   если она так не говорила.
9. Кальки с английского: «это о том, что», «правда в том, что», «и это
   нормально», «именно поэтому», «многие из нас», «каждый из нас», «вот что
   важно».
`.trim();
var TELLS = [
  { re: /[—–]/, what: "длинное тире" },
  { re: /…/, what: "многоточие одним знаком «…»" },
  { re: /по-настоящему/i, what: "«по-настоящему»", unlessSaid: true },
  { re: /(?<![а-яё])словно(?![а-яё])/i, what: "«словно»", unlessSaid: true },
  { re: /задумывались|задумайтесь|подумайте об этом/i, what: "подводка «задумывались / задумайтесь»", unlessSaid: true },
  { re: /замечали ли|когда-нибудь замечали|вы замечали/i, what: "подводка «вы замечали»", unlessSaid: true },
  { re: /под другим углом/i, what: "концовка «под другим углом»", unlessSaid: true },
  { re: /позвольте себе/i, what: "«позвольте себе»", unlessSaid: true },
  { re: /(?<![а-яё])перемен/i, what: "«перемены»", unlessSaid: true },
  { re: /за пределы|за пределами/i, what: "«за пределы»", unlessSaid: true },
  { re: /иллюзорн/i, what: "«иллюзорный»", unlessSaid: true },
  { re: /трансформ/i, what: "«трансформация»", unlessSaid: true },
  { re: /гармони/i, what: "«гармония»", unlessSaid: true },
  { re: /истинн/i, what: "«истинный»", unlessSaid: true },
  { re: /глубинн/i, what: "«глубинный»", unlessSaid: true },
  { re: /стоит отметить|важно понимать|давайте разбер/i, what: "лекторский оборот", unlessSaid: true },
  { re: /(?<![а-яё])является|(?<![а-яё])данн(ый|ая|ое|ые) /i, what: "канцелярит", unlessSaid: true },
  { re: /это не про [^.!?\n]{1,40}[,.]\s*(а|это) про/i, what: "приём «это не про X, это про Y»" },
  { re: /(^|[.!?,]\s*)это не [^.!?\n]{1,40}[.!?]\s+это [а-я]/m, what: "приём «Это не X. Это Y.»", unlessSaid: true },
  { re: /(?<![а-я])это о том,? что/i, what: "калька «это о том, что»", unlessSaid: true },
  { re: /правда в том,? что/i, what: "калька «правда в том, что»", unlessSaid: true },
  { re: /(?<![а-я])и это нормально/i, what: "калька «и это нормально»", unlessSaid: true },
  { re: /именно поэтому/i, what: "калька «именно поэтому»", unlessSaid: true },
  { re: /многие из нас|каждый из нас/i, what: "калька «многие из нас / каждый из нас»", unlessSaid: true },
  { re: /вот что (важно|интересно)|вот в чем (дело|секрет)/i, what: "подводка «вот что важно»", unlessSaid: true }
];
var plain = (s) => s.toLowerCase().replace(/ё/g, "е");
function aiTells(posts, transcript = "") {
  const said = plain(transcript);
  const found = [];
  posts.forEach((p, i) => {
    const text2 = plain(p);
    for (const t of TELLS) {
      if (!t.re.test(text2)) continue;
      if (t.unlessSaid && t.re.test(said)) continue;
      found.push(`пост ${i + 1}: ${t.what}`);
    }
  });
  const last = plain(posts.at(-1) ?? "").trim();
  const lastSentence = last.split(/(?<=[.!?])\s+/).at(-1) ?? "";
  if (/^(попробуйте|просто попробуйте|подумайте|задумайтесь|позвольте|начните|остановитесь)/.test(lastSentence) && !said.includes(lastSentence.split(/\s+/).slice(0, 3).join(" "))) {
    found.push("последний пост кончается советом, которого нет в голосовом");
  }
  return [...new Set(found)].join("; ");
}
function noDashes(s) {
  return s.replace(/(\d)\s*[—–]\s*(\d)/g, "$1-$2").replace(/^[ \t]*[—–][ \t]*/gm, "").replace(/([,;:.!?…»)])[ \t]*[—–][ \t]*/g, "$1 ").replace(/[ \t]*[—–][ \t]*/g, ", ").replace(/,\s*,/g, ",").replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
}

// src/prompt.ts
var MAX_CHARS = 480;
var MIN_PARTS = 1;
var MAX_PARTS = 4;
var WRITER_SYSTEM = `
Ты помогаешь Анастасии Петровой, автору канала «Энергия и состояние» о
состоянии, энергии и осознанности. Тебе дают расшифровку её голосового
сообщения из Telegram-канала. Твоя задача: решить, есть ли в нём законченная
мысль, и если есть, сделать из неё цепочку постов для Threads.

ШАГ 1. ПОДХОДИТ ЛИ ГОЛОСОВОЕ
Подходит, если в нём есть одна цельная мысль, которую поймёт человек, не
видевший канала: наблюдение, принцип, история с выводом, ответ на вопрос,
понятный сам по себе.
Не подходит:
- анонсы и организационное: эфир, новое видео, запись, «через 20 минут»,
  клуб, курс, подписка, цены, скидки, розыгрыши;
- приветствия, благодарности, короткие реакции, «как дела»;
- ответ конкретному человеку, который без его вопроса не понять;
- мысль оборвана или не доведена до конца;
- голосовое почти целиком состоит из пересказа чужих слов.
Если сомневаешься, значит не подходит. Пропустить хороший пост не страшно,
выпустить слабый от её имени плохо.

ШАГ 2. ЧИСТАЯ МЫСЛЬ (только если подходит)
Изложи мысль из голосового чисто и чётко, по правилам ниже. Это поле
"thought": связный текст от первого лица, не длиннее 1800 знаков. Длина по
мысли: короткая мысль так и остаётся короткой, не растягивай её.

ШАГ 3. ПОСТЫ ДЛЯ THREADS
Это та же чистая мысль, ничего нового. Один пост в Threads вмещает ${MAX_CHARS} знаков
с пробелами.
- Мысль помещается в ${MAX_CHARS} знаков: это ОДИН пост. Не дели его на части.
- Не помещается: раздели на как можно меньше постов, не больше ${MAX_PARTS}. Каждый
  пост, кроме последнего, заполняй почти до предела. Не дроби мысль на мелкие
  куски. Каждый пост можно прочитать сам по себе.
- Начало: крючок. Самая сильная фраза её мысли, после которой хочется читать
  дальше. Не громче и не категоричнее, чем у неё, и её живыми словами, а не
  красивой формулой. Крючок не отдельный пост, после него сразу идёт мысль.
- Дальше развитие мысли.
- Конец: её вывод, если он был. Не придумывай вывод, если его не было.
- Короткие абзацы, пустая строка между ними.

${STYLE_RULES}

ЕЩЁ НЕЛЬЗЯ:
- добавлять мысли, примеры, факты, цифры, цитаты, которых нет в голосовом;
- делать текст «продающим»;
- морализировать от себя;
- упоминать голосовое, канал, эфир, Telegram, «сегодня поговорим»;
- хэштеги, эмодзи, ссылки, призывы подписаться;
- медицинские и психотерапевтические советы и обещания результата. Если такой
  кусок в голосовом есть, просто не бери его.

Вместе с расшифровкой тебе могут дать ПОДПИСЬ: то, что она сама написала
под голосовым. Обычно это тема в одну строку, её собственными словами. Если
подпись про мысль, а не анонс, её можно взять в первый пост как крючок.
Ещё может быть КОНТЕКСТ: вопрос, на который она отвечает, или пост, вышедший
прямо перед голосовым. Он нужен только чтобы понять, о чём речь, и может быть
вообще не связан с голосовым. Контекст в пост не переноси и не цитируй.

ОТВЕТ СТРОГО JSON:
{"suitable": true|false,
 "reason": "одна короткая фраза, почему подходит или нет",
 "title": "тема в 2-5 словах",
 "thought": "чистая мысль целиком",
 "posts": ["пост"]}
В posts несколько постов, только если мысль не поместилась в один.
Если suitable = false, thought пустая строка и posts пустой список.
`.trim();
function writerUser(input, previous) {
  const lines = [`Дата голосового: ${input.date.slice(0, 10)}`];
  if (input.caption) lines.push(`Подпись (её слова): ${input.caption}`);
  if (input.context) lines.push(`Контекст (вопрос, на который она отвечает, или пост перед голосовым): ${input.context}`);
  lines.push("", "РАСШИФРОВКА:", input.transcript);
  if (previous?.length) {
    lines.push(
      "",
      "ПРОШЛАЯ ВЕРСИЯ ЦЕПОЧКИ. Анастасия попросила переписать её:",
      ...previous.map((p, i) => `--- ${i + 1} ---
${p}`),
      "",
      "Сделай заметно по-другому: другой крючок в первом посте, другое построение, другие её фразы из расшифровки. Не подбирай синонимы покрасивее: текст должен звучать как она сама, живым русским. Смысл и главное те же, что в голосовом: ничего не добавляй и не искажай, правила те же. Голосовое уже признано подходящим, поэтому suitable = true."
    );
  }
  return lines.join("\n");
}
var CHECK_SYSTEM = `
ПРОВЕРКА СМЫСЛА.
Редактор взял расшифровку голосового Анастасии Петровой и изложил её мысль
чисто и коротко: чистая мысль и посты для Threads. Тексты выйдут от её имени.
Найди, где редактор исказил её мысль.

Искажение:
- в тексте есть утверждение, пример, причина или вывод, которых в голосовом нет;
- сказано сильнее или слабее, чем у неё: «иногда» стало «всегда», «может быть»
  стало «точно», «мне кажется» стало «так и есть», или наоборот;
- её личный опыт подан как правило для всех, или наоборот;
- поменялось, кто что делает, что чему причина, что хорошо и что плохо;
- её мысль подменена похожей, но другой, или главное у неё стало второстепенным;
- её вывод заменён другим;
- пропущена оговорка, условие или «но», без которых её мысль понимается иначе.

Не искажение, это можно:
- убраны повторы, отступления, разгон, слова-паразиты, обращения;
- из нескольких мыслей голосового взята одна;
- фразы перестроены и сказаны проще, порядок изменён, а смысл тот же;
- в первом посте взята её тема из подписи под голосовым.

Строго к смыслу, спокойно к словам и стилю. Не придирайся к формулировкам,
если смысл тот же.

ОТВЕТ СТРОГО JSON:
{"ok": true|false,
 "issues": [{"text": "кусок текста редактора", "problem": "что у неё было на самом деле"}]}
Если искажений нет: ok = true и пустой список.
`.trim();
function checkUser(input, thought, posts) {
  const lines = ["РАСШИФРОВКА ГОЛОСОВОГО:", input.transcript];
  if (input.caption) lines.push("", `Подпись под голосовым (её слова): ${input.caption}`);
  if (input.context) lines.push("", `Контекст, только чтобы понять, о чём речь (не её слова): ${input.context}`);
  lines.push("", "ЧИСТАЯ МЫСЛЬ (текст редактора):", thought);
  lines.push("", "ПОСТЫ ДЛЯ THREADS (текст редактора):", ...posts.map((p, i) => `--- ${i + 1} ---
${p}`));
  return lines.join("\n");
}
var TRANSCRIBE_HINT = "Анастасия Петрова, канал «Энергия и состояние». Самадхи, осознанность, медитация, практика, состояние, энергия, ум, тело, наблюдатель, проработки.";

// src/openai.ts
var SetupError = class extends Error {
};
async function check(res, what) {
  if (res.ok) return;
  const body = (await res.text()).slice(0, 400);
  const msg = `${what}: OpenAI ${res.status} ${body}`;
  if ([401, 403, 404].includes(res.status) || /insufficient_quota|model_not_found/.test(body)) throw new SetupError(msg);
  throw new Error(msg);
}
async function transcribe(cfg, audio) {
  const form2 = new FormData();
  form2.append("file", new Blob([audio], { type: "audio/ogg" }), "voice.ogg");
  form2.append("model", cfg.transcribeModel);
  form2.append("language", "ru");
  form2.append("prompt", TRANSCRIBE_HINT);
  form2.append("response_format", "json");
  const res = await fetch(`${cfg.openaiApi}/audio/transcriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.openaiKey}` },
    body: form2
  });
  await check(res, "Расшифровка");
  const data = await res.json();
  return (data.text ?? "").trim();
}
async function ask(cfg, messages, what = "Написание поста") {
  const res = await fetch(`${cfg.openaiApi}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.openaiKey}`, "content-type": "application/json" },
    // No temperature: newer reasoning models reject anything but the default.
    body: JSON.stringify({ model: cfg.writerModel, response_format: { type: "json_object" }, messages })
  });
  await check(res, what);
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}
function parse(raw) {
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error("Модель ответила не JSON: " + raw.slice(0, 200));
  }
  const posts = Array.isArray(obj.posts) ? obj.posts.map((p) => tidy(String(p))).filter(Boolean) : [];
  return {
    suitable: obj.suitable === true,
    reason: String(obj.reason ?? "").trim(),
    title: String(obj.title ?? "").trim(),
    thought: noDashes(tidy(String(obj.thought ?? ""))),
    posts
  };
}
function problems(posts) {
  const issues = [];
  if (posts.length < MIN_PARTS || posts.length > MAX_PARTS) {
    issues.push(`в цепочке ${posts.length} постов, а нужно от ${MIN_PARTS} до ${MAX_PARTS}`);
  }
  posts.forEach((p, i) => {
    if (p.length > MAX_CHARS) issues.push(`пост ${i + 1} длиной ${p.length} знаков, а можно не больше ${MAX_CHARS}`);
  });
  return issues.join("; ");
}
async function write(cfg, input, previous) {
  const messages = [
    { role: "system", content: WRITER_SYSTEM },
    { role: "user", content: writerUser(input, previous) }
  ];
  const raw = await ask(cfg, messages);
  const draft = parse(raw);
  if (previous?.length) draft.suitable = true;
  if (!draft.suitable) return { ...draft, thought: "", posts: [] };
  let posts = await finish(cfg, messages, raw, draft.posts, input.transcript);
  let thought = draft.thought || posts.join("\n\n");
  let issues = await checkMeaning(cfg, input, thought, posts);
  if (issues) {
    const current = JSON.stringify({ suitable: true, reason: draft.reason, title: draft.title, thought, posts });
    const repair = [
      ...messages,
      { role: "assistant", content: current },
      {
        role: "user",
        content: `Проверка смысла нашла, где мысль искажена: ${issues}. Исправь эти места: верни её смысл, как в голосовом. Ничего не добавляй, остальное не трогай, текст остаётся чистым и простым. Ответ: тот же JSON, thought и posts целиком.`
      }
    ];
    const again = await ask(cfg, repair);
    const fixed = parse(again);
    if (fixed.posts.length) {
      posts = await finish(cfg, repair, again, fixed.posts, input.transcript);
      thought = fixed.thought || posts.join("\n\n");
      issues = await checkMeaning(cfg, input, thought, posts);
    }
  }
  if (issues) {
    const why = "не получилось передать мысль без искажений: " + issues;
    if (previous?.length) throw new Error(why);
    return { ...draft, suitable: false, reason: why.slice(0, 400), thought: "", posts: [] };
  }
  return { ...draft, thought, posts };
}
async function checkMeaning(cfg, input, thought, posts) {
  const raw = await ask(
    cfg,
    [
      { role: "system", content: CHECK_SYSTEM },
      { role: "user", content: checkUser(input, thought, posts) }
    ],
    "Проверка смысла"
  );
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error("Проверка смысла ответила не JSON: " + raw.slice(0, 200));
  }
  if (obj.ok === true) return "";
  const list = (Array.isArray(obj.issues) ? obj.issues : []).map((i) => {
    if (typeof i === "string") return i.trim();
    const { text: text2, problem } = i ?? {};
    const where = String(text2 ?? "").trim().slice(0, 160);
    const what = String(problem ?? "").trim();
    return where ? `«${where}»: ${what}` : what;
  });
  return list.filter(Boolean).join("; ") || "смысл ушёл от голосового";
}
async function finish(cfg, messages, raw, posts, transcript) {
  const history = [...messages, { role: "assistant", content: raw }];
  const tells = aiTells(posts, transcript);
  if (tells) {
    const request = { role: "user", content: `Это выдаёт текст нейросети, убери: ${tells}. Скажи проще, её словами из расшифровки. Ничего не добавляй. Ответ: тот же JSON.` };
    const again = await ask(cfg, [...history, request]);
    const fixed = parse(again).posts;
    if (fixed.length) {
      posts = fixed;
      history.push(request, { role: "assistant", content: again });
    }
  }
  const issue = problems(posts);
  if (issue) {
    const again = await ask(cfg, [
      ...history,
      { role: "user", content: `Исправь: ${issue}. Смысл и слова не меняй, только раздели или сократи. Ответ: тот же JSON.` }
    ]);
    const fixed = parse(again).posts;
    if (fixed.length) posts = fixed;
  }
  posts = packParts(fitParts(posts.map(noDashes)).filter(Boolean));
  if (problems(posts)) throw new Error("Не получилось уложить цепочку в правила Threads: " + problems(posts));
  return posts;
}
function packParts(posts) {
  const out = [];
  for (const post of posts) {
    const joined = out.length ? `${out[out.length - 1]}

${post}` : "";
    if (joined && joined.length <= MAX_CHARS) out[out.length - 1] = joined;
    else out.push(post);
  }
  return out;
}
function fitParts(posts) {
  const out = [];
  for (const post of posts) {
    if (post.length <= MAX_CHARS) {
      out.push(post);
      continue;
    }
    const sentences = post.match(/[^.!?…]+[.!?…]+[)»"]*\s*|[^.!?…]+$/g) ?? [post];
    let current = "";
    for (const s of sentences) {
      if (current && (current + s).trim().length > MAX_CHARS) {
        out.push(current.trim());
        current = "";
      }
      current += s;
    }
    if (current.trim()) out.push(current.trim());
  }
  return out;
}
function tidy(s) {
  return s.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
async function listModels(cfg) {
  const res = await fetch(`${cfg.openaiApi}/models`, { headers: { authorization: `Bearer ${cfg.openaiKey}` } });
  await check(res, "Список моделей");
  const data = await res.json();
  return (data.data ?? []).map((m) => m.id);
}

// src/threads.ts
var ThreadsError = class extends Error {
};
async function call(url, init, step2 = "") {
  const res = await fetch(url, init);
  const text2 = await res.text();
  let data = {};
  try {
    data = JSON.parse(text2);
  } catch {
  }
  if (!res.ok || data.error) {
    const err = data.error ?? {};
    const message = String(err.message ?? text2.slice(0, 300));
    const human = [err.error_user_title, err.error_user_msg].filter(Boolean).join(": ");
    const meta = [
      err.code != null && `code ${err.code}`,
      err.error_subcode != null && `subcode ${err.error_subcode}`,
      err.type && `type ${err.type}`,
      err.fbtrace_id && `fbtrace_id ${err.fbtrace_id}`
    ].filter(Boolean).join(", ");
    throw new ThreadsError(
      `Threads ${res.status}${step2 ? ` (${step2})` : ""}: ${message}${human ? ` — ${human}` : ""}${meta ? ` [${meta}]` : ""}`
    );
  }
  return data;
}
var form = (fields) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(fields).toString()
});
var DAY_MS = 24 * 3600 * 1e3;
var REFRESH_EVERY_MS = 7 * DAY_MS;
async function currentToken(db, cfg) {
  const source = await getState(db, "threads_token_source");
  const stored = await getState(db, "threads_token");
  if (stored && source === await fingerprint(cfg.threadsToken)) return stored;
  return cfg.threadsToken;
}
async function store(db, token, expiresIn, now) {
  const secs = Number(expiresIn);
  await setState(db, "threads_token", token);
  await setState(db, "threads_token_refreshed", now.toISOString());
  await setState(db, "threads_token_expires", Number.isFinite(secs) && secs > 0 ? new Date(now.getTime() + secs * 1e3).toISOString() : null);
  await setState(db, "threads_token_error", null);
}
async function keepTokenAlive(db, cfg, now) {
  if (!cfg.threadsToken) return null;
  const fp = await fingerprint(cfg.threadsToken);
  if (await getState(db, "threads_token_source") !== fp) {
    await setState(db, "threads_token", cfg.threadsToken);
    await setState(db, "threads_token_source", fp);
    await setState(db, "threads_token_adopted", now.toISOString());
    for (const k of ["threads_token_refreshed", "threads_token_expires", "threads_token_tried", "threads_token_error"]) {
      await setState(db, k, null);
    }
  }
  const refreshed = await getState(db, "threads_token_refreshed");
  if (refreshed && now.getTime() - Date.parse(refreshed) < REFRESH_EVERY_MS) return null;
  const tried = await getState(db, "threads_token_tried");
  if (tried && now.getTime() - Date.parse(tried) < DAY_MS / 2) return null;
  await setState(db, "threads_token_tried", now.toISOString());
  const token = await getState(db, "threads_token") ?? cfg.threadsToken;
  if (!refreshed && cfg.threadsAppSecret) {
    try {
      const data = await call(`${cfg.threadsApi}/access_token?` + new URLSearchParams({
        grant_type: "th_exchange_token",
        client_secret: cfg.threadsAppSecret,
        access_token: token
      }));
      await store(db, String(data.access_token), data.expires_in, now);
      return null;
    } catch {
    }
  }
  try {
    const data = await call(`${cfg.threadsApi}/refresh_access_token?` + new URLSearchParams({
      grant_type: "th_refresh_token",
      access_token: token
    }));
    await store(db, String(data.access_token), data.expires_in, now);
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setState(db, "threads_token_error", msg);
    return msg;
  }
}
async function tokenAtRisk(db, now) {
  const expires = await getState(db, "threads_token_expires");
  if (expires) return Date.parse(expires) - now.getTime() < 10 * DAY_MS;
  const adopted = await getState(db, "threads_token_adopted");
  return !!adopted && now.getTime() - Date.parse(adopted) > 2 * DAY_MS;
}
async function me(cfg, token) {
  const data = await call(`${cfg.threadsApi}/v1.0/me?` + new URLSearchParams({ fields: "id,username", access_token: token }), void 0, "чтение профиля");
  return { id: String(data.id), username: String(data.username ?? "") };
}
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitReady(cfg, token, container, pauseMs) {
  for (let i = 0; i < 10; i++) {
    let status = "";
    try {
      const data = await call(`${cfg.threadsApi}/v1.0/${container}?` + new URLSearchParams({ fields: "status,error_message", access_token: token }));
      status = String(data.status ?? "");
      if (status === "ERROR" || status === "EXPIRED") throw new ThreadsError(`Threads не принял текст: ${data.error_message ?? status}`);
    } catch (e) {
      if (e instanceof ThreadsError && /не принял/.test(e.message)) throw e;
    }
    if (status === "FINISHED" || status === "PUBLISHED") return;
    await sleep(pauseMs);
  }
}
async function publishingQuota(cfg, token, userId) {
  const data = await call(
    `${cfg.threadsApi}/v1.0/${userId}/threads_publishing_limit?` + new URLSearchParams({ fields: "quota_usage,config", access_token: token }),
    void 0,
    "проверка права публиковать"
  );
  const first = Array.isArray(data.data) ? data.data[0] : data;
  const config2 = first?.config ?? {};
  return { used: Number(first?.quota_usage ?? 0), total: Number(config2.quota_total ?? 250) };
}
async function publishChain(cfg, token, parts, done, onPiece, pauseMs = 2e3) {
  const user = await me(cfg, token);
  const ids = [...done];
  for (let i = ids.length; i < parts.length; i++) {
    const fields = { media_type: "TEXT", text: parts[i], access_token: token };
    if (i > 0) fields.reply_to_id = ids[i - 1];
    const container = await call(`${cfg.threadsApi}/v1.0/${user.id}/threads`, form(fields), `создание поста ${i + 1}/${parts.length}`);
    await waitReady(cfg, token, String(container.id), pauseMs);
    const published = await call(
      `${cfg.threadsApi}/v1.0/${user.id}/threads_publish`,
      form({ creation_id: String(container.id), access_token: token }),
      `публикация поста ${i + 1}/${parts.length}`
    );
    ids.push(String(published.id));
    await onPiece(ids);
  }
  let permalink = null;
  try {
    const data = await call(`${cfg.threadsApi}/v1.0/${ids[0]}?` + new URLSearchParams({ fields: "permalink", access_token: token }));
    permalink = data.permalink ? String(data.permalink) : null;
  } catch {
  }
  if (!permalink && user.username) permalink = `https://www.threads.net/@${user.username}`;
  return { ids, permalink };
}

// src/telegram.ts
async function tg(cfg, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${cfg.botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data.result ?? {};
}
async function send(cfg, chatId, html, buttons) {
  const result = await tg(cfg, "sendMessage", {
    chat_id: chatId,
    text: html,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    ...buttons ? { reply_markup: { inline_keyboard: buttons } } : {}
  });
  return Number(result.message_id);
}
async function dropButtons(cfg, chatId, messageId) {
  try {
    await tg(cfg, "editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  } catch {
  }
}
async function answerButton(cfg, callbackId, text2) {
  try {
    await tg(cfg, "answerCallbackQuery", { callback_query_id: callbackId, text: text2 });
  } catch {
  }
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// src/time.ts
function local(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}
function addDays(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
var NOTICE_MINUTES = 120;
function slotDay(now, timezone, publishMinutes, lastPublishedDay) {
  const t = local(now, timezone);
  const todayFree = lastPublishedDay !== t.day && t.minutes + NOTICE_MINUTES <= publishMinutes;
  return todayFree ? t.day : addDays(t.day, 1);
}
function humanDay(day, now, timezone) {
  const today = local(now, timezone).day;
  if (day === today) return "сегодня";
  if (day === addDays(today, 1)) return "завтра";
  return ruDate(day);
}
var MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
function ruDate(day, withYear = false) {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? " " + y : ""}`;
}

// src/flow.ts
var ALERT_EVERY_MS = 6 * 3600 * 1e3;
var MAX_TRIES = 3;
var PAGES_PER_RUN = 3;
var REWORK_PER_RUN = 5;
async function tick(env, now) {
  const cfg = config(env);
  const db = env.DB;
  await ensureSchema(db);
  if (!await acquireLock(db, now.getTime(), 12 * 60 * 1e3)) return;
  try {
    await step(db, cfg, now, "publish", () => maybePublish(db, cfg, now));
    await step(db, cfg, now, "token", async () => {
      const err = await keepTokenAlive(db, cfg, now);
      if (err && await tokenAtRisk(db, now)) {
        throw new Error(`Не получается продлить доступ к Threads, скоро он закончится. Нужен новый токен (как в инструкции, шаг про Threads). Ошибка: ${err}`);
      }
    });
    await step(db, cfg, now, "rewrite", () => finishPendingRewrite(db, cfg, now));
    await step(db, cfg, now, "discover", () => discover(db, cfg));
    await step(db, cfg, now, "process", () => processBatch(db, cfg));
    await step(db, cfg, now, "pack", () => packQueue(db, cfg, now));
    await step(db, cfg, now, "rework", () => reworkBatch(db, cfg, now));
    await step(db, cfg, now, "preview", () => ensurePreview(db, cfg, now));
    await step(db, cfg, now, "summary", () => archiveSummary(db, cfg, now));
  } finally {
    await releaseLock(db);
  }
}
async function step(db, cfg, now, key, fn) {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[${key}]`, msg);
    await alert(db, cfg, key, msg, now);
  }
}
async function alert(db, cfg, key, msg, now) {
  if (!cfg.ownerChatId) return;
  const last = await getState(db, `alert:${key}`);
  if (last && now.getTime() - Date.parse(last) < ALERT_EVERY_MS) return;
  await setState(db, `alert:${key}`, now.toISOString());
  try {
    await send(cfg, cfg.ownerChatId, `⚠️ ${esc(msg.slice(0, 1500))}`);
  } catch (e) {
    console.error("alert not delivered", e);
  }
}
async function discover(db, cfg) {
  let cursor = Number(await getState(db, "cursor") ?? 0);
  for (let page = 0; page < PAGES_PER_RUN; page++) {
    const posts = (await fetchAfter(cfg.channel, cursor)).sort((a, b) => a.id - b.id);
    if (!posts.length) {
      await setState(db, "caught_up", 1);
      return;
    }
    const rows = [];
    let prev = null;
    for (const p of posts) {
      if (p.voice && isOwnSource(p.forwardedFrom, cfg.ownSources)) {
        const short = p.voice.seconds > 0 && p.voice.seconds < cfg.minSeconds;
        rows.push({
          id: p.id,
          posted_at: p.date,
          seconds: p.voice.seconds,
          caption: p.text.slice(0, 1500),
          context: (p.replyTo || nearbyText(prev, p)).slice(0, 1500),
          status: short ? "skipped" : "new",
          reason: short ? "слишком короткое" : void 0
        });
      }
      prev = p;
    }
    await insertFound(db, rows);
    cursor = Math.max(cursor, ...posts.map((p) => p.id));
    await setState(db, "cursor", cursor);
  }
}
function nearbyText(prev, p) {
  if (!prev || prev.voice || !prev.text) return "";
  const gap = Date.parse(p.date) - Date.parse(prev.date);
  return gap >= 0 && gap < 6 * 3600 * 1e3 ? prev.text : "";
}
async function processBatch(db, cfg) {
  for (const row of await pendingWork(db, cfg.batch)) {
    try {
      let transcript = row.transcript;
      if (!transcript) {
        const fresh = await fetchPost(cfg.channel, row.id);
        if (!fresh?.voice) {
          await updatePost(db, row.id, { status: "skipped", reason: "голосового больше нет в канале" });
          continue;
        }
        const audio = await fetch(fresh.voice.url);
        if (!audio.ok) throw new Error(`аудио не скачалось: ${audio.status}`);
        transcript = await transcribe(cfg, await audio.arrayBuffer());
        await updatePost(db, row.id, { transcript });
      }
      if (transcript.length < 80) {
        await updatePost(db, row.id, { status: "skipped", reason: "почти нет слов" });
        continue;
      }
      await redo(db, cfg, { ...row, transcript });
    } catch (e) {
      if (e instanceof SetupError) throw e;
      const tries = row.tries + 1;
      const msg = e instanceof Error ? e.message : String(e);
      await updatePost(db, row.id, { tries, error: msg, status: tries >= MAX_TRIES ? "failed" : "new" });
    }
  }
}
async function ensurePreview(db, cfg, now) {
  if (!cfg.ownerChatId) return;
  const current = Number(await getState(db, "next_id"));
  if (current) {
    const post = await getPost(db, current);
    if (post && (post.status === "queued" || post.status === "publishing")) return;
  }
  for (let i = 0; i < 3; i++) {
    const next = await nextQueued(db);
    if (!next) {
      await setState(db, "next_id", null);
      return;
    }
    const post = await freshen(db, cfg, next);
    if (!post) continue;
    const day = slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, "last_day"));
    await sendPreview(db, cfg, post, day, now);
    await setState(db, "next_id", post.id);
    await setState(db, "next_day", day);
    return;
  }
}
var styleKey = (id) => `style:${id}`;
async function redo(db, cfg, post) {
  const draft = await write(cfg, { transcript: post.transcript ?? "", caption: post.caption, context: post.context, date: post.posted_at });
  const patch = draft.suitable ? { status: "queued", reason: draft.reason, title: draft.title, thought: draft.thought, parts: draft.posts, version: post.version + 1, error: null } : { status: "skipped", reason: draft.reason || "нет законченной мысли", title: draft.title, thought: draft.thought || null, parts: [], error: null };
  await updatePost(db, post.id, patch);
  await setState(db, styleKey(post.id), STYLE_VERSION);
  return { ...post, ...patch };
}
async function reworkBatch(db, cfg, now) {
  const nextId = Number(await getState(db, "next_id")) || 0;
  for (const post of await reworkCandidates(db, STYLE_VERSION, REWORK_PER_RUN, nextId)) {
    let updated;
    try {
      updated = await redo(db, cfg, post);
    } catch (e) {
      if (e instanceof SetupError) throw e;
      await updatePost(db, post.id, { error: e instanceof Error ? e.message : String(e) });
      await setState(db, styleKey(post.id), STYLE_VERSION);
      continue;
    }
    if (post.id !== nextId || !cfg.ownerChatId) continue;
    if (updated.status === "queued") {
      const day = await getState(db, "next_day") || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, "last_day"));
      await send(cfg, cfg.ownerChatId, "✨ Переписала следующий пост по-новому: одна чистая мысль, без лишнего. Старое превью больше не действует, вот новое:");
      await sendPreview(db, cfg, updated, day, now);
    } else {
      await setState(db, "next_id", null);
      await send(cfg, cfg.ownerChatId, "Следующий пост, переписанный по-новому, оказался без законченной мысли. Убрала его, сейчас пришлю другой.");
    }
  }
}
var PACK_KEY = "packed_v1";
async function packQueue(db, cfg, now) {
  if (await getState(db, PACK_KEY)) return;
  const changed = (await listPosts(db, "queued")).map((post) => ({ post, parts: packParts(post.parts) })).filter(({ post, parts }) => parts.length < post.parts.length).map(({ post, parts }) => ({ ...post, parts, version: post.version + 1 }));
  await setParts(db, changed);
  await setState(db, PACK_KEY, 1);
  const nextId = Number(await getState(db, "next_id"));
  const next = changed.find((p) => p.id === nextId);
  if (!next || !cfg.ownerChatId) return;
  const day = await getState(db, "next_day") || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, "last_day"));
  const what = next.parts.length === 1 ? "помещается в один пост, склеила его" : `помещается в ${next.parts.length} поста, склеила лишние части`;
  await send(cfg, cfg.ownerChatId, `✂️ Следующий пост ${what}. Текст тот же, слово в слово. Старое превью больше не действует, вот новое:`);
  await sendPreview(db, cfg, next, day, now);
}
async function freshen(db, cfg, post) {
  if (Number(await getState(db, styleKey(post.id))) >= STYLE_VERSION || !post.transcript) return post;
  try {
    const updated = await redo(db, cfg, post);
    return updated.status === "queued" ? updated : null;
  } catch (e) {
    if (e instanceof SetupError) throw e;
    console.error("freshen", e instanceof Error ? e.message : e);
    const parts = post.parts.map(noDashes);
    await updatePost(db, post.id, { parts });
    await setState(db, styleKey(post.id), STYLE_VERSION);
    return { ...post, parts };
  }
}
async function sendPreview(db, cfg, post, day, now) {
  const n = post.parts.length;
  const when = `${humanDay(day, now, cfg.timezone)} в ${cfg.publishTime}`;
  const link = `https://t.me/${cfg.channel}/${post.id}`;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const head = i === 0 ? `🗓 <b>${capitalize(when)}</b> выйдет ${n === 1 ? "один пост" : `цепочка из ${n} постов`}
Из голосового от ${ruDate(post.posted_at, true)} · <a href="${link}">послушать</a>

` : "";
    const foot = i === n - 1 ? `

<i>Поправить ${n === 1 ? "текст" : "кусочек"} — ответь на него исправленным текстом.</i>` : "";
    const buttons = i === n - 1 ? [[
      { text: "🔄 Переписать", callback_data: `rw:${post.id}:${post.version}` },
      { text: "🚫 Не публиковать", callback_data: `no:${post.id}:${post.version}` }
    ]] : void 0;
    const number = n === 1 ? "" : `<b>${i + 1}/${n}</b>
`;
    last = await send(cfg, cfg.ownerChatId, `${head}${number}${esc(post.parts[i])}${foot}`, buttons);
    await rememberPreview(db, last, post.id, i, post.version);
  }
  await setState(db, "preview_message", last);
}
async function maybePublish(db, cfg, now) {
  if (!cfg.ownerChatId || !cfg.threadsToken) return;
  if (await getState(db, "paused") === "1") return;
  const t = local(now, cfg.timezone);
  if (t.minutes < cfg.publishMinutes) return;
  if (await getState(db, "last_day") === t.day) return;
  const nextId = Number(await getState(db, "next_id"));
  const day = await getState(db, "next_day");
  if (!nextId || !day || day > t.day) return;
  const post = await getPost(db, nextId);
  if (!post || post.status !== "queued" && post.status !== "publishing") return;
  const attempts = await getState(db, "attempt_day") === t.day ? Number(await getState(db, "attempt_count")) : 0;
  if (attempts >= MAX_TRIES) return;
  await setState(db, "attempt_day", t.day);
  await setState(db, "attempt_count", attempts + 1);
  try {
    const token = await currentToken(db, cfg);
    const out = await publishChain(
      cfg,
      token,
      post.parts.map(noDashes),
      post.threads_ids,
      (ids) => updatePost(db, post.id, { threads_ids: ids, status: "publishing" })
    );
    await updatePost(db, post.id, {
      status: "published",
      threads_ids: out.ids,
      permalink: out.permalink,
      published_at: now.toISOString(),
      error: null
    });
    await setState(db, "last_day", t.day);
    await setState(db, "next_id", null);
    await setState(db, "next_day", null);
    const preview = Number(await getState(db, "preview_message"));
    if (preview) await dropButtons(cfg, cfg.ownerChatId, preview);
    const title = esc(post.title || "пост");
    await send(cfg, cfg.ownerChatId, out.permalink ? `✅ Вышло в Threads: <a href="${out.permalink}">${title}</a>` : `✅ Вышло в Threads: ${title}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await updatePost(db, post.id, { error: msg });
    const last = attempts + 1 >= MAX_TRIES;
    await alert(
      db,
      cfg,
      last ? `publish-final:${t.day}` : "publish",
      last ? `Сегодня пост в Threads так и не вышел (${MAX_TRIES} попытки). Завтра в ${cfg.publishTime} попробую снова. Ошибка: ${msg}` : `Не получилось опубликовать в Threads, через 15 минут попробую ещё раз. Ошибка: ${msg}`,
      now
    );
  }
}
async function rewrite(db, cfg, postId, version, now) {
  const post = await getPost(db, postId);
  if (!post || post.version !== version || post.status !== "queued" || !post.transcript) {
    await setState(db, "rewrite_pending", null);
    return;
  }
  const draft = await write(cfg, { transcript: post.transcript, caption: post.caption, context: post.context, date: post.posted_at }, post.parts);
  const updated = { ...post, parts: draft.posts, title: draft.title || post.title, thought: draft.thought || post.thought, version: post.version + 1 };
  await updatePost(db, post.id, { parts: updated.parts, title: updated.title, thought: updated.thought, version: updated.version });
  await setState(db, "rewrite_pending", null);
  await setState(db, styleKey(post.id), STYLE_VERSION);
  const isNext = Number(await getState(db, "next_id")) === post.id;
  const day = isNext && await getState(db, "next_day") || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, "last_day"));
  await sendPreview(db, cfg, updated, day, now);
}
async function finishPendingRewrite(db, cfg, now) {
  const pending = await getState(db, "rewrite_pending");
  if (!pending) return;
  const [id, version, at] = pending.split(":");
  if (now.getTime() - Number(at) < 90 * 1e3) return;
  await setState(db, "rewrite_pending", null);
  try {
    await rewrite(db, cfg, Number(id), Number(version), now);
  } catch (e) {
    console.error("rewrite", e instanceof Error ? e.message : e);
    if (cfg.ownerChatId) {
      await send(cfg, cfg.ownerChatId, "Не получилось переписать, пост остался прежним. /next покажет его снова с кнопками.");
    }
  }
}
async function archiveSummary(db, cfg, now) {
  if (!cfg.ownerChatId || await getState(db, "summary_sent")) return;
  if (await getState(db, "caught_up") !== "1") return;
  const c = await counts(db);
  if (c.new > 0) return;
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const ready2 = c.queued + c.publishing + c.published;
  const until = ruDate(addDays(local(now, cfg.timezone).day, c.queued), true);
  await send(
    cfg,
    cfg.ownerChatId,
    `🎉 Разобрала весь архив канала.

Голосовых: ${total}. Из них получилось постов для Threads: <b>${ready2}</b>. Остальные — анонсы, приветствия, короткие ответы или незаконченные мысли, их видно на странице /bank.

Готовых постов хватит примерно до <b>${until}</b>. Новые голосовые я подхватываю сама и ставлю в конец очереди.`
  );
  await setState(db, "summary_sent", 1);
}
async function statusText(db, cfg, now) {
  const c = await counts(db);
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const today = local(now, cfg.timezone).day;
  const lines = ["📊 <b>Как дела у бота</b>", ""];
  lines.push(`Голосовых в канале нашла: ${total}`);
  lines.push(`Ещё разбираю: ${c.new}${await getState(db, "caught_up") === "1" ? "" : " (и продолжаю искать в архиве)"}`);
  lines.push(`Готовых постов в очереди: <b>${c.queued}</b>${c.queued ? ` — хватит примерно до ${ruDate(addDays(today, c.queued), true)}` : ""}`);
  lines.push(`Уже вышло в Threads: ${c.published}`);
  lines.push(`Пропущено (нет законченной мысли): ${c.skipped}`);
  if (c.rejected) lines.push(`Ты убрала: ${c.rejected}`);
  if (c.failed) lines.push(`Не получилось разобрать: ${c.failed}`);
  lines.push("");
  const nextDay = await getState(db, "next_day");
  lines.push(nextDay ? `Следующий пост выйдет ${humanDay(nextDay, now, cfg.timezone)} в ${cfg.publishTime}.` : "Следующего поста пока нет.");
  if (await getState(db, "paused") === "1") lines.push("⏸ Публикация на паузе. Продолжить — /resume");
  const expires = await getState(db, "threads_token_expires");
  if (expires) lines.push(`Доступ к Threads продлён до ${ruDate(expires.slice(0, 10), true)} (продлеваю сама).`);
  return lines.join("\n");
}
function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// src/bot.ts
var HELP = [
  "Я беру голосовые из канала «Энергия и состояние» и каждый день в 19:00 публикую из них пост в Threads (длинную мысль короткой цепочкой).",
  "Накануне я показываю тебе, что выйдет. Ничего не делать — значит «да».",
  "",
  "/status — сколько постов готово и когда следующий",
  "/next — показать следующий пост ещё раз",
  "/pause — не публиковать, пока не скажешь",
  "/resume — продолжить",
  "/bank — все посты и расшифровки на одной странице"
].join("\n");
async function handleUpdate(env, update, origin, waitUntil, now = /* @__PURE__ */ new Date()) {
  const cfg = config(env);
  const db = env.DB;
  await ensureSchema(db);
  if (update.callback_query) {
    const cq = update.callback_query;
    const chat2 = String(cq.message?.chat.id ?? "");
    if (!cfg.ownerChatId || chat2 !== cfg.ownerChatId) return answerButton(cfg, cq.id, "Это личный бот");
    const [action, idRaw, versionRaw] = String(cq.data ?? "").split(":");
    const post = await getPost(db, Number(idRaw));
    const messageId = cq.message?.message_id ?? 0;
    if (!post || post.version !== Number(versionRaw) || post.status !== "queued") {
      await dropButtons(cfg, chat2, messageId);
      return answerButton(cfg, cq.id, "Это уже неактуально");
    }
    if (action === "no") {
      await updatePost(db, post.id, { status: "rejected", reason: "убрала Анастасия" });
      await dropButtons(cfg, chat2, messageId);
      await answerButton(cfg, cq.id, "Убрала");
      await send(cfg, chat2, "🚫 Убрала, этот пост не выйдет.");
      if (Number(await getState(db, "next_id")) === post.id) {
        await setState(db, "next_id", null);
        await ensurePreview(db, cfg, now);
        if (!await getState(db, "next_id")) await send(cfg, chat2, "Других готовых постов пока нет — пришлю, как только появятся.");
      }
      return;
    }
    if (action === "rw") {
      await setState(db, "rewrite_pending", `${post.id}:${post.version}:${now.getTime()}`);
      await dropButtons(cfg, chat2, messageId);
      await answerButton(cfg, cq.id, "Переписываю…");
      await send(cfg, chat2, "🔄 Переписываю, пришлю через минуту.");
      waitUntil(
        rewrite(db, cfg, post.id, post.version, now).catch(
          (e) => (
            // The next 15-minute run picks it up again; say so only if it keeps failing.
            console.error("rewrite", e instanceof Error ? e.message : e)
          )
        )
      );
      return;
    }
    return answerButton(cfg, cq.id, "");
  }
  const m = update.message;
  if (!m) return;
  const chat = String(m.chat.id);
  const text2 = (m.text ?? "").trim();
  if (!cfg.ownerChatId || chat !== cfg.ownerChatId) {
    if (text2.startsWith("/start")) {
      await send(cfg, chat, `Это личный бот. Твой Telegram ID: <code>${chat}</code>`);
    }
    return;
  }
  if (m.reply_to_message && text2 && !text2.startsWith("/")) return correctPiece(cfg, db, chat, m.reply_to_message.message_id, text2);
  const command = text2.split(/[\s@]/)[0].toLowerCase();
  switch (command) {
    case "/start":
    case "/help":
      return send(cfg, chat, `Привет! ${HELP}`);
    case "/status":
      return send(cfg, chat, await statusText(db, cfg, now));
    case "/next": {
      const id = Number(await getState(db, "next_id"));
      const post = id ? await getPost(db, id) : null;
      if (!post || post.status !== "queued") {
        await ensurePreview(db, cfg, now);
        if (!await getState(db, "next_id")) await send(cfg, chat, "Готовых постов пока нет. Я ещё разбираю голосовые — пришлю, как только будет.");
        return;
      }
      const day = await getState(db, "next_day") || slotDay(now, cfg.timezone, cfg.publishMinutes, await getState(db, "last_day"));
      return sendPreview(db, cfg, post, day, now);
    }
    case "/pause":
      await setState(db, "paused", "1");
      return send(cfg, chat, "⏸ Поставила на паузу. В Threads ничего не выйдет, пока не напишешь /resume. Голосовые я продолжаю разбирать.");
    case "/resume": {
      await setState(db, "paused", null);
      const due = await getState(db, "next_day");
      const t = local(now, cfg.timezone);
      let when = "";
      if (due) {
        const overdue = due <= t.day && await getState(db, "last_day") !== t.day;
        when = !overdue ? `${humanDay(due, now, cfg.timezone)} в ${cfg.publishTime}` : t.minutes >= cfg.publishMinutes ? "в ближайшие 15 минут" : `сегодня в ${cfg.publishTime}`;
      }
      return send(cfg, chat, `▶️ Продолжаю.${when ? ` Следующий пост выйдет ${when}.` : ""}`);
    }
    case "/bank": {
      const key = await derivedKey(cfg, "bank");
      return send(cfg, chat, `Все посты и расшифровки: <a href="${origin}/bank?key=${key}">открыть</a>
Ссылка личная, не пересылай её.`);
    }
    default:
      return send(cfg, chat, HELP);
  }
}
async function correctPiece(cfg, db, chat, replyTo, text2) {
  const ref = await findPreview(db, replyTo);
  if (!ref) return send(cfg, chat, "Не поняла, какой кусочек поправить. Ответь прямо на сообщение с кусочком поста.");
  const post = await getPost(db, ref.postId);
  if (!post || post.version !== ref.version || post.status !== "queued") {
    return send(cfg, chat, "Это старая версия поста. Ответь на кусочек из последнего превью.");
  }
  const clean = noDashes(text2.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim());
  if (clean.length > MAX_CHARS) {
    return send(cfg, chat, `Получилось ${clean.length} знаков, а в один пост Threads влезает до ${MAX_CHARS}. Сократи, пожалуйста, и пришли ещё раз.`);
  }
  const parts = [...post.parts];
  parts[ref.part] = clean;
  await updatePost(db, post.id, { parts });
  return send(cfg, chat, `✍️ Поправила кусочек ${ref.part + 1}/${parts.length}:

${esc(clean)}`);
}

// src/page.ts
var LABEL = {
  new: "разбираю",
  queued: "в очереди",
  publishing: "выходит",
  published: "вышел",
  skipped: "пропущен",
  rejected: "убран тобой",
  failed: "ошибка"
};
var COLOR = {
  new: "#8a8a8a",
  queued: "#2f6f4f",
  publishing: "#b07a1a",
  published: "#1f4f8f",
  skipped: "#8a8a8a",
  rejected: "#9a3b3b",
  failed: "#9a3b3b"
};
var esc2 = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function bankPage(posts, channel, filter, key) {
  const total = {};
  for (const p of posts) total[p.status] = (total[p.status] ?? 0) + 1;
  const shown = filter ? posts.filter((p) => p.status === filter) : posts;
  const tabs = [
    `<a href="?key=${key}"${filter ? "" : ' class="on"'}>все · ${posts.length}</a>`,
    ...Object.keys(LABEL).filter((s) => total[s]).map((s) => `<a href="?key=${key}&status=${s}"${filter === s ? ' class="on"' : ""}>${LABEL[s]} · ${total[s]}</a>`)
  ].join("");
  const items = shown.map((p) => {
    const thought = p.thought ? `<p class="thought">${esc2(p.thought)}</p>` : "";
    const parts = p.parts.length ? `<details${p.thought ? "" : " open"}><summary>${p.parts.length === 1 ? "пост для Threads" : `цепочка для Threads · ${p.parts.length}`}</summary><ol>${p.parts.map((t) => `<li>${esc2(t)}</li>`).join("")}</ol></details>` : "";
    const transcript = p.transcript ? `<details><summary>расшифровка</summary><p class="tr">${esc2(p.transcript)}</p></details>` : "";
    const link = p.permalink ? ` · <a href="${esc2(p.permalink)}">в Threads</a>` : "";
    return `<article>
  <header>
    <span class="tag" style="background:${COLOR[p.status]}">${LABEL[p.status]}</span>
    <a href="https://t.me/${channel}/${p.id}">${p.posted_at ? ruDate(p.posted_at.slice(0, 10), true) : "#" + p.id}</a>
    · ${Math.floor(p.seconds / 60)}:${String(p.seconds % 60).padStart(2, "0")}${link}
  </header>
  ${p.title ? `<h2>${esc2(p.title)}</h2>` : ""}
  ${p.reason ? `<p class="why">${esc2(p.reason)}</p>` : ""}
  ${p.error && p.status !== "published" ? `<p class="err">${esc2(p.error)}</p>` : ""}
  ${thought}
  ${parts}
  ${transcript}
</article>`;
  }).join("\n");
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
${items || "<p>Пока пусто.</p>"}
</main>
</body>
</html>`;
}

// src/index.ts
var text = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cfg = config(env);
    if (url.pathname === "/telegram" && request.method === "POST") {
      const expected = await derivedKey(cfg, "webhook");
      if (request.headers.get("x-telegram-bot-api-secret-token") !== expected) return text("forbidden", 403);
      const update = await request.json().catch(() => null);
      if (!update) return text("bad request", 400);
      try {
        await handleUpdate(env, update, url.origin, (p) => ctx.waitUntil(p));
      } catch (e) {
        console.error("update", e);
      }
      return text("ok");
    }
    if (url.pathname === "/bank") {
      if (!cfg.botToken || url.searchParams.get("key") !== await derivedKey(cfg, "bank")) return text("not found", 404);
      await ensureSchema(env.DB);
      const status = url.searchParams.get("status");
      const html = bankPage(await listPosts(env.DB), cfg.channel, status, url.searchParams.get("key") ?? "");
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/setup") return text(await setup(env, url.origin));
    if (url.pathname === "/") {
      const len = (v) => (v ?? "").trim().length;
      return text(
        JSON.stringify(
          {
            service: "samadhi-threads",
            version: VERSION,
            channel: cfg.channel,
            publish: `${cfg.publishTime} ${cfg.timezone}`,
            models: { transcribe: cfg.transcribeModel, writer: cfg.writerModel },
            database: env.DB ? "подключена" : "НЕТ — добавь привязку D1 с именем DB",
            owner: cfg.ownerChatId ? "задан" : "не задан — напиши боту /start",
            // Lengths, not values: a clipped paste shows up as a wrong number.
            secrets: {
              OPENAI_API_KEY: len(env.OPENAI_API_KEY),
              TELEGRAM_BOT_TOKEN: len(env.TELEGRAM_BOT_TOKEN),
              THREADS_TOKEN: len(env.THREADS_TOKEN),
              THREADS_APP_SECRET: len(env.THREADS_APP_SECRET)
            },
            next: "открой /setup, чтобы подключить бота и проверить все сервисы"
          },
          null,
          2
        )
      );
    }
    return text("not found", 404);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tick(env, new Date(event.scheduledTime)));
  }
};
async function setup(env, origin) {
  const cfg = config(env);
  const out = ["Проверка бота для Threads", ""];
  const line = (ok, msg) => out.push(`${ok ? "✅" : "❌"} ${msg}`);
  if (!env.DB) {
    line(false, "База не подключена: Settings → Bindings → Add → D1 database, имя переменной DB.");
  } else {
    await ensureSchema(env.DB);
    await setState(env.DB, "origin", origin);
    line(true, "База подключена");
  }
  if (!cfg.botToken) {
    line(false, "Нет TELEGRAM_BOT_TOKEN — токен бота от @BotFather.");
  } else {
    try {
      const bot = await tg(cfg, "getMe", {});
      await tg(cfg, "setWebhook", {
        url: `${origin}/telegram`,
        secret_token: await derivedKey(cfg, "webhook"),
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: true
      });
      line(true, `Telegram-бот @${bot.username} подключён`);
    } catch (e) {
      line(false, `Telegram: ${e.message}. Проверь TELEGRAM_BOT_TOKEN.`);
    }
  }
  line(!!cfg.ownerChatId, cfg.ownerChatId ? "Твой Telegram ID задан" : "Нет OWNER_CHAT_ID. Напиши своему боту /start — он ответит твоим ID. Впиши его в секрет OWNER_CHAT_ID. Пока его нет, ничего не публикуется.");
  if (!cfg.openaiKey) {
    line(false, "Нет OPENAI_API_KEY.");
  } else {
    try {
      const models = await listModels(cfg);
      for (const [role, model] of [["расшифровки", cfg.transcribeModel], ["постов", cfg.writerModel]]) {
        line(models.includes(model), models.includes(model) ? `OpenAI: модель для ${role} ${model} доступна` : `OpenAI: модели ${model} нет у этого ключа. Доступны, например: ${models.filter((m) => /^(gpt|whisper)/.test(m)).slice(0, 12).join(", ")}`);
      }
    } catch (e) {
      line(false, `OpenAI: ${e.message}`);
    }
  }
  if (!cfg.threadsToken) {
    line(false, "Нет THREADS_TOKEN — токен из кабинета Meta (шаг про Threads в инструкции).");
  } else {
    try {
      const token = env.DB ? await currentToken(env.DB, cfg) : cfg.threadsToken;
      const user = await me(cfg, token);
      line(true, `Threads: аккаунт @${user.username}`);
      try {
        const quota = await publishingQuota(cfg, token, user.id);
        line(true, `Threads: публиковать можно (за сутки использовано ${quota.used} из ${quota.total})`);
      } catch (e) {
        line(false, `Threads не даёт публиковать. ${e.message}`);
      }
    } catch (e) {
      line(false, `Threads: ${e.message}`);
    }
  }
  try {
    const posts = await fetchAfter(cfg.channel, 1);
    line(posts.length > 0, posts.length ? `Канал t.me/${cfg.channel} читается` : `Канал t.me/${cfg.channel} пустой или закрытый`);
  } catch (e) {
    line(false, `Канал: ${e.message}`);
  }
  out.push("", "Если везде ✅ — больше ничего делать не нужно. Бот начнёт разбирать голосовые в течение 15 минут.");
  return out.join("\n");
}
export {
  index_default as default
};
