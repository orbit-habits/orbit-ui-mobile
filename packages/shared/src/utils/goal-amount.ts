const PLACES = 4
const NUMBER_TEXT = /^[\d.,\s\u00a0\u202f]*\d[\d.,\s\u00a0\u202f]*$/
const GROUP_BREAK = /[.,\s\u00a0\u202f]/

function isWholePart(whole: string): boolean {
  const parts = whole.split(GROUP_BREAK)
  if (parts.length === 1) return /^\d*$/.test(whole)
  return /^[1-9]\d{0,2}$/.test(parts[0]!) && parts.slice(1).every((part) => /^\d{3}$/.test(part))
}

function decimalMark(body: string, locale: string): '.' | ',' | null {
  const lastPoint = body.lastIndexOf('.')
  const lastComma = body.lastIndexOf(',')
  if (lastPoint >= 0 && lastComma >= 0) return lastPoint > lastComma ? '.' : ','
  if (lastPoint < 0 && lastComma < 0) return null
  const mark = lastPoint >= 0 ? '.' : ','
  const once = body.indexOf(mark) === body.lastIndexOf(mark)
  const groupMark = locale.toLowerCase().startsWith('pt') ? '.' : ','
  return once && !(mark === groupMark && isWholePart(body)) ? mark : null
}

/**
 * The number in a typed text, in the way that people of the language write it (https://www.w3.org/WAI/WCAG2/supplemental/patterns/o4p08-input-formats).
 * Portuguese groups thousands with a point and marks decimals with a comma, English does the reverse, and a space groups in both.
 * A single mark that does not make groups of three digits is a decimal mark, so 1,5 and 1.5 are one and a half in both. Null when the text is no number.
 */
export function readTypedNumber(text: string, locale: string): number | null {
  const trimmed = text.trim()
  const sign = /^[-+]/.test(trimmed) ? trimmed[0]! : ''
  const body = trimmed.slice(sign.length)
  if (!NUMBER_TEXT.test(body)) return null
  const decimal = decimalMark(body, locale)
  const cut = decimal ? body.lastIndexOf(decimal) : body.length
  const whole = body.slice(0, cut)
  const fraction = body.slice(cut + 1)
  if ((decimal && whole.includes(decimal)) || !isWholePart(whole) || !/^\d*$/.test(fraction)) return null
  const digits = whole.replaceAll(/[.,\s\u00a0\u202f]/g, '')
  if (digits === '' && fraction === '') return null
  const value = Number(`${sign}${digits || '0'}.${fraction || '0'}`)
  return Number.isFinite(value) ? value : null
}

/** The positive number in the text of an amount. Null when the text is no positive number. */
export function parseGoalAmount(text: string, locale: string): number | null {
  const value = readTypedNumber(text, locale)
  return value !== null && value > 0 ? value : null
}

/** An amount as the text of its field, with the decimal mark of the language. */
export function goalAmountText(value: number | string, locale: string): string {
  return locale === 'pt-BR' ? String(value).replace('.', ',') : String(value)
}

/** The number that the large stepper shows for a typed amount. An empty or wrong text shows 0. */
export function goalAmountShown(text: string, locale: string): number {
  return parseGoalAmount(text, locale) ?? 0
}

/** The amount after a step of the stepper, as the text of the field. Floating point noise never shows (0.1 plus 1 is 1.1). */
export function goalAmountFromStepper(value: number, locale = 'en'): string {
  const rounded = Math.round(value * 10 ** PLACES) / 10 ** PLACES
  return goalAmountText(Math.max(0, rounded), locale)
}
