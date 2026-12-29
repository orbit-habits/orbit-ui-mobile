import { readAppNavigationHistory } from '@/lib/app-navigation-history'

type BackNavigation =
  | { kind: 'history'; route: string | undefined }
  | { kind: 'fallback'; route: string }

/** The earlier page of this tab inside the app, with no guess from the browser history. */
export function getPreviousAppEntry(): string | undefined {
  const { entries, index } = readAppNavigationHistory()
  const currentEntry = `${globalThis.location.pathname}${globalThis.location.search}`
  return entries[index] === currentEntry ? entries[index - 1] : undefined
}

export function getBackNavigation(fallbackRoute: string): BackNavigation {
  const { entries, index } = readAppNavigationHistory()
  const currentEntry = `${globalThis.location.pathname}${globalThis.location.search}`
  const previousEntry = entries[entries[index] === currentEntry ? index - 1 : index]
  if (previousEntry) return { kind: 'history', route: previousEntry }

  const referrer = globalThis.document.referrer
  const hasSameOriginReferrer = URL.canParse(referrer) && new URL(referrer).origin === globalThis.location.origin
  if (globalThis.history.length > 1 && hasSameOriginReferrer) {
    return { kind: 'history', route: undefined }
  }

  return { kind: 'fallback', route: fallbackRoute }
}
