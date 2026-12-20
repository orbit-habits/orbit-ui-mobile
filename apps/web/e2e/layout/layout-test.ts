import { test as base, type ConsoleMessage, type Page, type WebError } from '@playwright/test'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { assertNoHydrationErrors, hydrationProbeScript, waitForFullHydration } from './hydration-guard'
import { LAYOUT_ORIGIN } from '../support/env'
import { waitForStreamedDocument } from '../../test-support/streamed-document'
import { configFixture } from '../../test-support/hermetic/mock-api/fixtures/config'
import { FLAGS_STORAGE_KEY } from '../../lib/flags-storage-key'
import { lastKnownFlagsOf, type LastKnownFlags } from '@orbit/shared/utils'
import { guidedFlowsConfig, pinGuidedFlows } from './profile-session'

export async function advanceLayoutClock(page: Page, milliseconds: number): Promise<void> {
  await page.clock.setFixedTime(new Date(Date.parse(LAYOUT_FIXED_TIME) + milliseconds))
}

/** Stores the flags in the cache that the app reads before its config loads, on each document of the page. */
export async function seedDeviceFlags(page: Pick<Page, 'addInitScript'>, flags: LastKnownFlags): Promise<void> {
  await page.addInitScript({ content: `try { localStorage.setItem(${JSON.stringify(FLAGS_STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(flags))}) } catch { /* WHY: setItem throws when storage is full or blocked, and the page then loads with no cached flags. https://developer.mozilla.org/en-US/docs/Web/API/Storage/setItem */ }` })
}

/** Stores the flags that production serves, for a page with no session, where no config ever loads. */
export async function seedGuidedDeviceFlags(page: Pick<Page, 'addInitScript'>): Promise<void> {
  await seedDeviceFlags(page, lastKnownFlagsOf(guidedFlowsConfig))
}

function isLayoutAppDocument(page: Page): boolean {
  return new URL(page.url()).origin === LAYOUT_ORIGIN
}

/** The device holds the flags that the hermetic config serves, as it does after any earlier launch, so the first frame is the screen that the loaded config shows and no context flips after load. A spec that serves another config through the session override sets the flags of that config here. A spec that covers the flag-off path on purpose sets `guidedFlows` to false, which serves that config and stores its flags. */
export const test = base.extend<{ layoutHydrationGuard: void; deviceFlags: LastKnownFlags; guidedFlows: boolean | undefined }>({
  guidedFlows: [undefined, { option: true }],
  deviceFlags: [lastKnownFlagsOf(configFixture), { option: true }],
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
  page: async ({ page, context, javaScriptEnabled, deviceFlags, guidedFlows }, runTest) => {
    const pinned = guidedFlows === undefined ? undefined : await pinGuidedFlows(context, guidedFlows)
    await seedDeviceFlags(page, pinned ? lastKnownFlagsOf(pinned) : deviceFlags)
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
