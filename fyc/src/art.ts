/**
 * ВСЕ КАРТИНКИ ПРИЛОЖЕНИЯ — ЗДЕСЬ.
 *
 * Картинки лежат в папке public/art. Чтобы заменить картинку:
 *   1. положи свой файл в public/art (можно .svg, .png, .jpg, .webp);
 *   2. если имя файла то же, что было, больше ничего делать не нужно;
 *      если другое — поменяй путь в этом файле.
 * Лучше квадратные картинки с прозрачным фоном, от 256×256.
 */

/** Аватарка клуба в шапке. */
export const AVATAR = '/art/avatar.jpg';

/** Камни-уровни. Порядок и баллы задаются в worker/env.ts (STONES). */
export const STONE_ART: Record<string, string> = {
  quartz: '/art/stones/quartz.svg',
  jade: '/art/stones/jade.svg',
  amber: '/art/stones/amber.svg',
  amethyst: '/art/stones/amethyst.svg',
  sapphire: '/art/stones/sapphire.svg',
  emerald: '/art/stones/emerald.svg',
  pearl: '/art/stones/pearl.svg',
  diamond: '/art/stones/diamond.svg'
};

/** Значки разделов библиотеки, групп и челленджей. */
export const ICON_ART: Record<string, string> = {
  podcast: '/art/icons/podcast.svg',
  live: '/art/icons/live.svg',
  practice: '/art/icons/practice.svg',
  film: '/art/icons/film.svg',
  text: '/art/icons/text.svg',
  ageless: '/art/icons/ageless.svg',
  dna: '/art/icons/dna.svg',
  daily: '/art/icons/daily.svg',
  emdr: '/art/icons/emdr.svg'
};

export const iconArt = (key: string) => ICON_ART[key] || ICON_ART.text;
