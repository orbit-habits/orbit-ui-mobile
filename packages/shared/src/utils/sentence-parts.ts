import { timeZoneCityName } from './time-zone-names'
export type SentencePart = string | { id: string; text: string }

/**
 * Splits one translated sentence into plain text and the words that a person can change.
 * A word is written `<id>text</id>` in the message, so a language can move each word where its grammar needs it.
 */
export function parseSentence(message: string, values: Readonly<Record<string, string>> = {}): SentencePart[] {
  const filled = message.replaceAll(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
  const parts: SentencePart[] = []
  let last = 0
  for (const found of filled.matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) {
    if (found.index > last) parts.push(filled.slice(last, found.index))
    parts.push({ id: found[1]!, text: found[2]! })
    last = found.index + found[0].length
  }
  if (last < filled.length) parts.push(filled.slice(last))
  return parts
}

/** The city of an IANA time zone, for a sentence: "America/Sao_Paulo" gives "Sao Paulo". */
export function timeZoneCity(timeZone: string | null | undefined, locale?: string | null): string {
  return timeZoneCityName(timeZone, locale)
}
