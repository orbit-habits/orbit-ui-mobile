const PLACES = 4

/** The number in the text of an amount. A comma counts as the decimal point. Null when the text is no positive number. */
export function parseGoalAmount(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null
}

/** The number that the large stepper shows for a typed amount. An empty or wrong text shows 0. */
export function goalAmountShown(text: string): number {
  return parseGoalAmount(text) ?? 0
}

/** The amount after a step of the stepper, as the text of the field. Floating point noise never shows (0.1 plus 1 is 1.1). */
export function goalAmountFromStepper(value: number): string {
  const rounded = Math.round(value * 10 ** PLACES) / 10 ** PLACES
  return String(Math.max(0, rounded))
}
