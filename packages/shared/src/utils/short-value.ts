const SHORT_VALUE = 24

/** A value this short stands on one line of a sentence at 360 wide, so its words never part. A longer one, such as the name of a habit, breaks with the text. */
export function isShortValue(text: string): boolean {
  return text.trim().length <= SHORT_VALUE
}
