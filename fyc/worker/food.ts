import Anthropic from '@anthropic-ai/sdk';
import { dayOf, addDays, now, json, HttpError, type Env } from './env';

/**
 * Food diary: a member sends a photo (or a few words) of a meal, Claude estimates
 * calories and macros, and the result is saved in her own diary by day.
 * The photo itself is never stored: only the numbers and the dish name.
 */

/** Default model; override with the FOOD_MODEL variable (claude-opus-5-6 is ~2x the price, claude-haiku-5-5 far cheaper). */
const DEFAULT_MODEL = 'claude-sonnet-5-6';
/** Default number of recognitions per member per day; override with FOOD_DAILY_LIMIT. */
const DEFAULT_LIMIT = 5;

const SYSTEM = `Ты — нутрициолог в женском клубе про нестарение и здоровье. По фото еды (и/или описанию) оцени, что это за блюдо, примерный вес каждой составляющей, калории и БЖУ.

Как оценивать:
- Порцию определяй по размеру тарелки, приборов, рук и упаковки. Если описание участницы противоречит фото, верь описанию (она знает вес и состав лучше).
- Учитывай невидимое: масло при жарке, заправки, соусы, сахар в напитках — по типичным рецептам.
- Числа — целые, реалистичные, без завышения и занижения. Если не уверена, выбери самое вероятное значение и поставь confidence "low".
- dish — короткое название блюда по-русски (2–5 слов).
- items — составляющие с весом в граммах и калориями; сумма калорий items должна совпадать с kcal.
- comment — одно короткое тёплое предложение на «ты»: что хорошо в этой еде или что можно добавить (белок, клетчатка, зелень). Без морали и без запретов. Пиши просто, как подруга, без тире и канцелярита.
- Если на фото нет еды или напитка, поставь is_food=false, остальные числа 0.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_food', 'dish', 'items', 'kcal', 'protein', 'fat', 'carbs', 'confidence', 'comment'],
  properties: {
    is_food: { type: 'boolean' },
    dish: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'grams', 'kcal'],
        properties: { name: { type: 'string' }, grams: { type: 'integer' }, kcal: { type: 'integer' } }
      }
    },
    kcal: { type: 'integer' },
    protein: { type: 'integer' },
    fat: { type: 'integer' },
    carbs: { type: 'integer' },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    comment: { type: 'string' }
  }
} as const;

interface Estimate {
  is_food: boolean; dish: string; items: { name: string; grams: number; kcal: number }[];
  kcal: number; protein: number; fat: number; carbs: number; confidence: 'high' | 'medium' | 'low'; comment: string;
}

const limitOf = (env: Env) => Math.max(0, Number(env.FOOD_DAILY_LIMIT || DEFAULT_LIMIT) || DEFAULT_LIMIT);
const int = (v: unknown, max = 20000) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));

async function usedToday(env: Env, uid: number, day: string) {
  return (await env.DB.prepare('SELECT n FROM food_usage WHERE user_id = ? AND day = ?').bind(uid, day).first<{ n: number }>())?.n ?? 0;
}

async function estimate(env: Env, image: string, mediaType: string, text: string): Promise<Estimate> {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const model = env.FOOD_MODEL || DEFAULT_MODEL;
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: mediaType as 'image/jpeg', data: image } });
  content.push({ type: 'text', text: `Описание от участницы: ${text}` });

  // Haiku has no server-side fallback; the bigger models retry on a default fallback model if they decline.
  const fallback = model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const };
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content }],
      ...fallback
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) { console.error('food: bad ANTHROPIC_API_KEY'); throw new HttpError(503, 'Распознавание еды сейчас не настроено. Напиши Насте'); }
    if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, 'Слишком много фото сразу. Попробуй через минуту');
    if (e instanceof Anthropic.BadRequestError) { console.error('food: bad request', e.message); throw new HttpError(400, 'Не получилось прочитать фото. Попробуй другое'); }
    if (e instanceof Anthropic.APIError) { console.error('food: api', e.status, e.message); throw new HttpError(502, 'Распознавание сейчас не отвечает. Попробуй чуть позже'); }
    throw e;
  }
  if (res.stop_reason !== 'end_turn') {
    console.error('food: stop', res.stop_reason);
    throw new HttpError(422, 'Не получилось разобрать это фото. Попробуй снять поближе или добавь пару слов');
  }
  const out = res.content.find((b) => b.type === 'text');
  try {
    return JSON.parse(out && out.type === 'text' ? out.text : '') as Estimate;
  } catch {
    throw new HttpError(422, 'Не получилось разобрать это фото. Попробуй ещё раз');
  }
}

function row(r: any) {
  return {
    id: r.id, day: r.day, at: r.at, dish: r.dish, kcal: r.kcal, protein: r.protein, fat: r.fat, carbs: r.carbs,
    items: JSON.parse(r.items || '[]'), comment: r.note || '', confidence: r.confidence || '', source: r.source || 'photo', edited: !!r.edited
  };
}

async function diary(env: Env, uid: number, day: string) {
  const today = dayOf(env);
  const items = (await env.DB.prepare('SELECT * FROM food_log WHERE user_id = ? AND day = ? ORDER BY at').bind(uid, day).all<any>()).results.map(row);
  const from = addDays(day, -6);
  const sums = (await env.DB.prepare('SELECT day, SUM(kcal) AS kcal FROM food_log WHERE user_id = ? AND day BETWEEN ? AND ? GROUP BY day').bind(uid, from, day).all<{ day: string; kcal: number }>()).results;
  const by = new Map(sums.map((s) => [s.day, s.kcal]));
  const week = Array.from({ length: 7 }, (_, i) => { const d = addDays(from, i); return { day: d, kcal: by.get(d) || 0 }; });
  const total = items.reduce((t, i) => ({ kcal: t.kcal + i.kcal, protein: t.protein + i.protein, fat: t.fat + i.fat, carbs: t.carbs + i.carbs }), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
  const limit = limitOf(env);
  return { day, today, items, total, week, enabled: !!env.ANTHROPIC_API_KEY, limit, left: Math.max(0, limit - (await usedToday(env, uid, today))) };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function foodRoutes(env: Env, req: Request, path: string, uid: number): Promise<Response | null> {
  const m = req.method;
  if (path === '/api/food' && m === 'GET') {
    const d = new URL(req.url).searchParams.get('day') || '';
    return json(await diary(env, uid, DAY.test(d) ? d : dayOf(env)));
  }

  if (path === '/api/food' && m === 'POST') {
    if (!env.ANTHROPIC_API_KEY) throw new HttpError(503, 'Распознавание еды скоро заработает');
    const b = ((await req.json().catch(() => ({}))) || {}) as any;
    const text = String(b.text || '').trim().slice(0, 300);
    let image = String(b.image || '');
    let mediaType = 'image/jpeg';
    const dm = image.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,/);
    if (dm) { mediaType = dm[1]; image = image.slice(dm[0].length); }
    // a few words from the member are required: they matter more for accuracy than the photo
    if (text.length < 3) throw new HttpError(400, 'Напиши пару слов, что это за блюдо');
    if (image.length > 6_000_000) throw new HttpError(413, 'Фото слишком большое');

    const today = dayOf(env);
    const limit = limitOf(env);
    if ((await usedToday(env, uid, today)) >= limit) throw new HttpError(429, `Сегодня уже ${limit} распознаваний, это максимум на день. Завтра можно снова`);

    const e = await estimate(env, image, mediaType, text);
    if (!e.is_food) throw new HttpError(422, 'Кажется, на фото нет еды. Попробуй другое фото');
    await env.DB.prepare('INSERT INTO food_usage (user_id, day, n) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1').bind(uid, today).run();
    const items = (e.items || []).slice(0, 12).map((i) => ({ name: String(i.name).slice(0, 60), grams: int(i.grams, 5000), kcal: int(i.kcal, 5000) }));
    const r = await env.DB.prepare(
      'INSERT INTO food_log (user_id, day, at, dish, items, kcal, protein, fat, carbs, note, confidence, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *'
    ).bind(uid, today, now(), String(e.dish || 'Блюдо').slice(0, 80), JSON.stringify(items), int(e.kcal), int(e.protein, 2000), int(e.fat, 2000), int(e.carbs, 2000),
      String(e.comment || '').slice(0, 300), e.confidence || '', image ? 'photo' : 'text').first<any>();
    return json({ entry: row(r), diary: await diary(env, uid, today) });
  }

  // add by hand, without recognition (does not count toward the daily limit)
  if (path === '/api/food/manual' && m === 'POST') {
    const b = ((await req.json().catch(() => ({}))) || {}) as any;
    const dish = String(b.dish || '').trim().slice(0, 80);
    if (!dish) throw new HttpError(400, 'Напиши, что это за блюдо');
    const day = DAY.test(b.day || '') && b.day <= dayOf(env) ? b.day : dayOf(env);
    await env.DB.prepare('INSERT INTO food_log (user_id, day, at, dish, items, kcal, protein, fat, carbs, note, confidence, source, edited) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)')
      .bind(uid, day, now(), dish, '[]', int(b.kcal), int(b.protein, 2000), int(b.fat, 2000), int(b.carbs, 2000), '', '', 'manual').run();
    return json(await diary(env, uid, day));
  }

  const mt = path.match(/^\/api\/food\/(\d+)$/);
  if (mt && (m === 'PATCH' || m === 'DELETE')) {
    const id = Number(mt[1]);
    const r = await env.DB.prepare('SELECT day FROM food_log WHERE id = ? AND user_id = ?').bind(id, uid).first<{ day: string }>();
    if (!r) throw new HttpError(404, 'Запись не найдена');
    if (m === 'DELETE') await env.DB.prepare('DELETE FROM food_log WHERE id = ? AND user_id = ?').bind(id, uid).run();
    else {
      const b = ((await req.json().catch(() => ({}))) || {}) as any;
      await env.DB.prepare('UPDATE food_log SET dish = ?, kcal = ?, protein = ?, fat = ?, carbs = ?, edited = 1 WHERE id = ? AND user_id = ?')
        .bind(String(b.dish || 'Блюдо').trim().slice(0, 80), int(b.kcal), int(b.protein, 2000), int(b.fat, 2000), int(b.carbs, 2000), id, uid).run();
    }
    return json(await diary(env, uid, r.day));
  }
  return null;
}
