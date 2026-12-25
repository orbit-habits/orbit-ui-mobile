/** Portuguese says "à 1:00" and "às 2:00": one o'clock is singular, and each other hour is plural. A text with no such pair stays the same. */
export function agreeHourArticle(text: string): string {
  return text.replace(/(^|[\s,(])([àÀ])s (?=0?1:\d\d)/g, '$1$2 ')
}
