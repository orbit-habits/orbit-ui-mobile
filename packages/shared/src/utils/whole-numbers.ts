const TIE = '\u00a0'
const LONGEST_WHOLE = 18
const NUMBER_AND_NEXT = /(^| )([^ ]*\d[^ ]*(?: de)? [^ ]+)/g
const MONTH_AND_DAY = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\p{L}* \d{1,2},?(?= |$)/gu

function tie(text: string): string {
  return text.length <= LONGEST_WHOLE ? text.replaceAll(' ', TIE) : text
}

/** Keeps a number and its unit, and a day and its month, on one line: "100 km" and "20 de fevereiro" never break. */
export function keepNumbersWhole(text: string): string {
  return text
    .replace(MONTH_AND_DAY, (whole) => tie(whole))
    .replace(NUMBER_AND_NEXT, (_, before: string, whole: string) => `${before}${tie(whole)}`)
}

/** The parts of a text that can go to the next line. */
export function lineParts(text: string): string[] {
  return text.split(/[ \n\t]+/).filter(Boolean)
}

/** The line under a notice: its words, then its age and where it leads. The age and the place never part. */
export function noticeNote(body: string, age: string, place: string | null): string {
  return `${body} · ${[age, place].filter(Boolean).join(' · ').replaceAll(' ', TIE)}`
}
