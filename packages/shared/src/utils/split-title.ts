/** Breaks a title into two even lines for `BigTitle`: the last two words go to the second line. A text with a "|" keeps it. */
export function splitTitle(text: string): string {
  if (text.includes('|')) return text
  const words = text.trim().split(/\s+/)
  if (words.length < 3) return text.trim()
  const at = words.length === 3 ? 1 : Math.ceil(words.length / 2)
  return `${words.slice(0, at).join(' ')}|${words.slice(at).join(' ')}`
}
