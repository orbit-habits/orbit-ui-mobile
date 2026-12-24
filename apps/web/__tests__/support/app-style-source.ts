import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** The app loads `components/chat/chat.css` from its components, after the global sheet, so a browser test that compiles `app/globals.css` adds it in the same order. */
export function appStyleSource(globalsPath: string): string {
  return `${readFileSync(globalsPath, 'utf8')}\n${readFileSync(resolve(globalsPath, '../../components/chat/chat.css'), 'utf8')}`
}
