const PLACES = 4

/** The number in a typed text. A comma counts as the decimal point, because a Brazilian keyboard writes it. Null when the text is no number. */
export function readTypedNumber(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(value) ? value : null
}

/** The positive number in the text of an amount. Null when the text is no positive number. */
export function parseGoalAmount(text: string): number | null {
  const value = readTypedNumber(text)
  return value !== null && value > 0 ? value : null
}

/** An amount as the text of its field, with the decimal mark of the language. */
export function goalAmountText(value: number | string, locale: string): string {
  return locale === 'pt-BR' ? String(value).replace('.', ',') : String(value)
}

/** The number that the large stepper shows for a typed amount. An empty or wrong text shows 0. */
export function goalAmountShown(text: string): number {
  return parseGoalAmount(text) ?? 0
}

/** The amount after a step of the stepper, as the text of the field. Floating point noise never shows (0.1 plus 1 is 1.1). */
export function goalAmountFromStepper(value: number, locale = 'en'): string {
  const rounded = Math.round(value * 10 ** PLACES) / 10 ** PLACES
  return goalAmountText(Math.max(0, rounded), locale)
}
