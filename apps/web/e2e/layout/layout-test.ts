import { test as base, type ConsoleMessage, type Page, type WebError } from '@playwright/test'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { assertNoHydrationErrors, hydrationProbeScript, waitForFullHydration } from './hydration-guard'
import { LAYOUT_ORIGIN } from '../support/env'
import { waitForStreamedDocument } from '../../test-support/streamed-document'
import { seedClassicFlows } from './profile-session'

export async function advanceLayoutClock(page: Page, milliseconds: number): Promise<void> {
  await page.clock.setFixedTime(new Date(Date.parse(LAYOUT_FIXED_TIME) + milliseconds))
}

function isLayoutAppDocument(page: Page): boolean {
  return new URL(page.url()).origin === LAYOUT_ORIGIN
}

export const test = base.extend<{ layoutHydrationGuard: void; classicFlows: boolean }>({
  classicFlows: [false, { option: true }],
  layoutHydrationGuard: [async ({ context }, runTest) => {
    const messages: string[] = []
    const onConsole = (message: ConsoleMessage) => messages.push(message.text())
    const onWebError = (error: WebError) => messages.push(error.error().message)
    context.on('console', onConsole)
    context.on('weberror', onWebError)
    try {
      await runTest()
    } finally {
      context.off('console', onConsole)
      context.off('weberror', onWebError)
      assertNoHydrationErrors(messages)
    }
  }, { auto: true }],
  page: async ({ page, context, javaScriptEnabled, classicFlows }, runTest) => {
    if (classicFlows) await seedClassicFlows(context)
    await advanceLayoutClock(page, 0)
    await page.addInitScript({ content: hydrationProbeScript })
    const navigate = page.goto.bind(page)
    page.goto = async (url, options) => {
      const response = await navigate(url, options)
      if (options?.waitUntil !== 'commit' && options?.waitUntil !== 'domcontentloaded') {
        // WHY: A page with scripts off never runs the inline reveal of a streamed segment, so the wait would not end https://nextjs.org/docs/app/api-reference/file-conventions/loading
        if (javaScriptEnabled !== false) await page.evaluate(waitForStreamedDocument)
        if (javaScriptEnabled && isLayoutAppDocument(page)) await waitForFullHydration(page)
      }
      return response
    }
    await runTest(page)
  },
})
