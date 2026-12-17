/**
 * How Anastasia sounds, and what gives a text away as written by a model.
 *
 * Measured on her archive (Dec 2026): in her 485 transcribed voice messages
 * she says "ребят", "смотрите", "понимаете", "просто", "на самом деле" all the
 * time and speaks to people on "вы". The first 400 chains the bot wrote had a
 * long dash in 397 of them, and about 40% of their words were not hers:
 * "по-настоящему", "задумывались", "замечали", "словно", invented closing
 * advice. Those are exactly the things people notice.
 *
 * The rules go to the model (STYLE_RULES); aiTells() checks the answer and
 * asks for one more pass; noDashes() is the last guard before anything is
 * shown or published, because a dash is the one tell that must never get out.
 */

/** Bump when the rules change, so queued chains get one more pass before she sees them. */
export const STYLE_VERSION = 2;

export const STYLE_RULES = `
ГОЛОС: ЭТО ГЛАВНОЕ. ПРАВКА МИНИМАЛЬНАЯ
Это её речь, а не твой текст. Бери её предложения из расшифровки как есть и
правь минимально. Есть в расшифровке слово? Бери его, а не синоним
покрасивее. Своих фраз не пиши, не пересказывай своими словами.
Мысль должна быть чистой: если она говорит одно и то же несколько раз
разными словами, оставь один раз, самый сильный вариант. Без повторов.
Она говорит людям «вы» и часто «ребят». Её живые слова: «смотрите»,
«понимаете», «просто», «на самом деле», «реально», «вообще». Оставляй их там,
где она их сказала, и не вставляй туда, где не говорила.
Короткие предложения. Можно начинать с «А», «И», «Но». Пусть текст будет
немного неровным, как живая речь. Не вылизывай его.
Убирай только слова-паразиты («короче», «как бы», «вот», «типа», «ну»,
«то есть»), повторы, оговорки и то, что живо только в устной речи.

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
6. Приёмы ради эффекта: «это не про X, это про Y», «не X, а Y», перечисления
   по три, зеркальные фразы, абзацы одной длины.
7. Многоточия и восклицательные знаки, которых не было в её речи.
8. Пафос и эзотерика поверх её слов: «вселенная», «исцеление», «вибрации»,
   если она так не говорила.
`.trim();

interface Tell {
  re: RegExp;
  what: string;
  /** Not a tell if she says it herself in this very voice message. */
  unlessSaid?: boolean;
}

const TELLS: Tell[] = [
  { re: /[—–]/, what: 'длинное тире' },
  { re: /…/, what: 'многоточие одним знаком «…»' },
  { re: /по-настоящему/i, what: '«по-настоящему»', unlessSaid: true },
  { re: /(?<![а-яё])словно(?![а-яё])/i, what: '«словно»', unlessSaid: true },
  { re: /задумывались|задумайтесь|подумайте об этом/i, what: 'подводка «задумывались / задумайтесь»', unlessSaid: true },
  { re: /замечали ли|когда-нибудь замечали|вы замечали/i, what: 'подводка «вы замечали»', unlessSaid: true },
  { re: /под другим углом/i, what: 'концовка «под другим углом»', unlessSaid: true },
  { re: /позвольте себе/i, what: '«позвольте себе»', unlessSaid: true },
  { re: /(?<![а-яё])перемен/i, what: '«перемены»', unlessSaid: true },
  { re: /за пределы|за пределами/i, what: '«за пределы»', unlessSaid: true },
  { re: /иллюзорн/i, what: '«иллюзорный»', unlessSaid: true },
  { re: /трансформ/i, what: '«трансформация»', unlessSaid: true },
  { re: /гармони/i, what: '«гармония»', unlessSaid: true },
  { re: /истинн/i, what: '«истинный»', unlessSaid: true },
  { re: /глубинн/i, what: '«глубинный»', unlessSaid: true },
  { re: /стоит отметить|важно понимать|давайте разбер/i, what: 'лекторский оборот', unlessSaid: true },
  { re: /(?<![а-яё])является|(?<![а-яё])данн(ый|ая|ое|ые) /i, what: 'канцелярит', unlessSaid: true },
  { re: /это не про [^.!?\n]{1,40}[,.]\s*(а|это) про/i, what: 'приём «это не про X, это про Y»' },
];

const plain = (s: string) => s.toLowerCase().replace(/ё/g, 'е');

/**
 * What gives the chain away, in words the model can act on; '' if nothing.
 * A word she really says in this voice message is hers to keep.
 */
export function aiTells(posts: string[], transcript = ''): string {
  const said = plain(transcript);
  const found: string[] = [];
  posts.forEach((p, i) => {
    const text = plain(p);
    for (const t of TELLS) {
      if (!t.re.test(text)) continue;
      if (t.unlessSaid && t.re.test(said)) continue;
      found.push(`пост ${i + 1}: ${t.what}`);
    }
  });
  const last = plain(posts.at(-1) ?? '').trim();
  const lastSentence = last.split(/(?<=[.!?])\s+/).at(-1) ?? '';
  if (/^(попробуйте|просто попробуйте|подумайте|задумайтесь|позвольте|начните|остановитесь)/.test(lastSentence) &&
      !said.includes(lastSentence.split(/\s+/).slice(0, 3).join(' '))) {
    found.push('последний пост кончается советом, которого нет в голосовом');
  }
  return [...new Set(found)].join('; ');
}

/**
 * The last guard: no long or medium dash leaves the bot, whatever the model
 * or anyone typed. A dash between words becomes a comma, a range of numbers
 * a hyphen, a dash opening a line disappears.
 */
export function noDashes(s: string): string {
  return s
    .replace(/(\d)\s*[—–]\s*(\d)/g, '$1-$2')
    .replace(/^[ \t]*[—–][ \t]*/gm, '')
    .replace(/([,;:.!?…»)])[ \t]*[—–][ \t]*/g, '$1 ')
    .replace(/[ \t]*[—–][ \t]*/g, ', ')
    .replace(/,\s*,/g, ',')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
