import type { BrowserContext, Locator, Route } from '@playwright/test'
import { LAYOUT_ORIGIN } from '../support/env'

export const NAVIGATION_HOLD_MS = 1500

/**
 * Opens a destination so that its loading boundary shows until the navigation fetch is released.
 * A pointer or focus event on a destination link starts a full prefetch in app/(app)/layout.tsx, and
 * Next gives a prefetch that is still pending to the navigation, so the click is dispatched with neither.
 * The mount prefetches carry the loading boundaries, so they settle before the click and are never held.
 */
export async function openThroughHeldNavigation(context: BrowserContext, link: Locator, arrive: () => Promise<void>) {
  const matches = (url: URL) => url.origin === LAYOUT_ORIGIN
  const hold = async (route: Route) => {
    const headers = route.request().headers()
    if (headers.rsc !== '1' || headers['next-router-prefetch'] !== undefined) return route.fallback()
    await new Promise((resolve) => setTimeout(resolve, NAVIGATION_HOLD_MS))
    return route.fallback().catch(() => {})
  }
  await link.page().waitForLoadState('networkidle')
  await context.route(matches, hold)
  try {
    await link.dispatchEvent('click')
    await arrive()
  } finally {
    await context.unroute(matches, hold)
  }
}
