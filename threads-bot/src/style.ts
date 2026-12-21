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
 * The first answer to that was "minimal edit, keep her phrases as they are".
 * She read the result (Dec 21) and said: too much left over, the thought comes
 * out crooked; transcribe it and rewrite it into a clean, clear thought. So the
 * model now distils one thought out of the speech and states it plainly; her
 * meaning only, her key words, but sentences rebuilt wherever speech made them
 * hard to follow.
 *
 * Then she said: my thought must not be distorted. Cleaning a thought is where
 * a model quietly makes it louder, more general, or a better-known idea that
 * sounds close. So the rules now put her meaning above smoothness, and every
 * text is checked against the transcript by a separate pass (CHECK_SYSTEM in
 * prompt.ts) before it can be queued.
 *
 * Then she said (Dec 21, evening): the text must read as written natively,
 * not by a model. What still gave it away was not single words but the way a
 * model retells: her clear phrases replaced by its own smoother ones, English
 * calques ("это о том, что", "правда в том, что", "и это нормально"),
 * nouns where she uses verbs, her thought turned into a neat slogan, and none
 * of her own spoken words left. So a clear phrase of hers now stays almost as
 * she said it, only cleaned, and those calques are tells too.
 *
 * The rules go to the model (STYLE_RULES); aiTells() checks the answer and
 * asks for one more pass; noDashes() is the last guard before anything is
 * shown or published, because a dash is the one tell that must never get out.
 */

/** Bump when the rules change: everything not yet published is written again from its transcript. */
export const STYLE_VERSION = 5;

export const STYLE_RULES = `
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
  { re: /(^|[.!?,]\s*)это не [^.!?\n]{1,40}[.!?]\s+это [а-я]/m, what: 'приём «Это не X. Это Y.»', unlessSaid: true },
  { re: /(?<![а-я])это о том,? что/i, what: 'калька «это о том, что»', unlessSaid: true },
  { re: /правда в том,? что/i, what: 'калька «правда в том, что»', unlessSaid: true },
  { re: /(?<![а-я])и это нормально/i, what: 'калька «и это нормально»', unlessSaid: true },
  { re: /именно поэтому/i, what: 'калька «именно поэтому»', unlessSaid: true },
  { re: /многие из нас|каждый из нас/i, what: 'калька «многие из нас / каждый из нас»', unlessSaid: true },
  { re: /вот что (важно|интересно)|вот в чем (дело|секрет)/i, what: 'подводка «вот что важно»', unlessSaid: true },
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
