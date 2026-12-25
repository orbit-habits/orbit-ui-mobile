import 'server-only'
import { createHash } from 'node:crypto'
import type { AbstractIntlMessages } from 'next-intl'
import { renderedTexts } from '@/lib/rendered-texts'

interface TextsFile {
  href: string
  body: string
}

const files = new WeakMap<AbstractIntlMessages, TextsFile>()

/** The file that holds the texts of one language. Its address holds the hash of the texts, so a browser keeps it until a text changes. */
export function textsFile(locale: string, texts: AbstractIntlMessages): TextsFile {
  const known = files.get(texts)
  if (known) return known
  const body = JSON.stringify(texts)
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 16)
  const file = { href: `/texts/${locale}.${hash}.json`, body }
  files.set(texts, file)
  renderedTexts.set(file.href, texts)
  return file
}
