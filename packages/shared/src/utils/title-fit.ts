const ADVANCE: Readonly<Record<number, string>> = {
  210: '·', 253: '|', 255: ' ', 259: 'IÍ', 261: 'ilí', 263: 'j', 284: "',‘’", 287: '!.:;', 292: '`', 352: '[]', 384: '/\\', 387: ')', 391: 'r°', 393: '(', 419: 'ª', 436: 'º', 437: 'f', 438: '-', 444: '1', 457: 't', 458: '{}', 492: '"“”', 519: 'z', 525: 's', 535: '*F', 543: 'L', 546: 'v', 556: '7EÉÊ', 558: 'k', 576: 'Z', 577: 'aáàâãä', 579: '?', 581: 'eéê', 588: 'T', 589: 'cç', 592: 'x', 594: '&', 596: '2', 600: '5', 603: 'P', 606: '8J', 607: '3', 608: '$S', 613: 'oóôõö', 615: 'hnuyúüñ', 617: '69', 618: 'V', 620: '+<=>^_~×', 621: 'Y', 622: 'K', 632: 'R', 633: '4AÁÀÂÃ', 634: '#', 639: 'bdgpq', 642: 'X', 643: 'CÇ', 646: '0', 656: 'H', 661: 'G', 663: 'B', 665: 'D', 668: 'N', 671: 'UÚ', 674: 'OQÓÔÕ', 761: '%', 769: '…', 788: 'w', 855: 'm', 878: 'M', 892: 'W', 1017: '@',
}
const WIDEST = 1017
const letters = new Map(Object.entries(ADVANCE).flatMap(([width, list]) => [...list].map((letter) => [letter, Number(width)] as const)))
const TITLE_TRACKING = -0.045

export const TITLE_SIZE = { min: 20, max: 32 } as const

/** The width of a title line for each pixel of its size. */
export function titleLineRatio(line: string): number {
  const list = [...line]
  return list.reduce((sum, letter) => sum + (letters.get(letter) ?? WIDEST), 0) / 1000 + TITLE_TRACKING * list.length
}

const LABEL_SHARE = 0.95

/** About how wide a label is, for each pixel of its size, in the text font of the app. */
export function labelRatio(label: string): number {
  return ([...label].reduce((sum, letter) => sum + (letters.get(letter) ?? WIDEST), 0) / 1000) * LABEL_SHARE
}

/** The words of a large title in one or two even lines. A "|" sets the break. */
export function splitTitle(text: string): string[] {
  const set = text.split('|').map((line) => line.trim())
  if (set.length > 1) return set
  const words = text.trim().split(/\s+/)
  if (text.length <= 9 || words.length === 1) return [words.join(' ')]
  const cuts = words.slice(1).map((_, index) => [words.slice(0, index + 1).join(' '), words.slice(index + 1).join(' ')])
  const longest = (lines: string[]) => Math.max(...lines.map((line) => line.length))
  return cuts.reduce((best, next) => (longest(next) < longest(best) ? next : best), cuts[0]!)
}

/** The same words for a screen reader and for a place with one line. */
export function plainTitle(text: string): string {
  return splitTitle(text).join(' ')
}

/** The largest size at which each line fits the width. */
export function fitTitle(text: string, { width, max = TITLE_SIZE.max }: Readonly<{ width: number; max?: number }>): { lines: string[]; size: number } {
  const lines = splitTitle(text)
  const ratio = Math.max(...lines.map(titleLineRatio))
  return { lines, size: Math.max(TITLE_SIZE.min, Math.min(max, Math.floor(width / ratio))) }
}
