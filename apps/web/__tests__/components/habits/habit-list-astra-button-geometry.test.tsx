import { afterAll, beforeAll, expect, it } from 'vitest'
import { SPACING } from '@orbit/shared/theme'
import { measureShellScrollEnd } from '@/e2e/layout/shell-scroll-extent'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { buildHabitListScrollAssets } from '@/__tests__/support/habit-list-scroll-assets'

let browser: Browser
let launch: BrowserLaunch | undefined
let stylesheet: string
let script: string
registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
beforeAll(async () => { ({ stylesheet, script } = await buildHabitListScrollAssets()) }, 30_000)
afterAll(async () => { await closeChrome(launch) })

it.each([390, 1280])('clears the pinned selection tray at the end of the real habit list at %ipx', async width => {
  const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
  try {
    await page.route('https://habit-list.test/', route => route.fulfill({ contentType: 'text/html',
      body: `<!doctype html><style>${stylesheet}</style><div id="root" data-count="100"></div>` }))
    await page.goto('https://habit-list.test/')
    await page.addScriptTag({ content: script })
    await page.locator('[data-habit-title="Habit 0"]').waitFor()
    await page.locator('[data-habit-row-body]').first().click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Select', exact: true }).click()
    const tray = page.getByTestId('bulk-action-bar')
    await tray.waitFor({ state: 'visible' })
    const resting = (await tray.boundingBox())!
    const measured = await page.locator('[data-shell-scroller]').evaluate(measureShellScrollEnd)
    expect(await page.locator('[data-testid="habit-row"]').last().getAttribute('data-habit-title')).toBe('Habit 99')
    const box = (await tray.boundingBox())!
    expect(box, JSON.stringify({ box, resting })).toEqual(resting)
    expect(measured.lastTop).toBeGreaterThanOrEqual(measured.scrollerTop)
    expect(box.y - measured.lastBottom, JSON.stringify({ box, measured })).toBeGreaterThanOrEqual(SPACING.s16 - 1)
    expect(await page.locator('[data-composer-root]').count()).toBe(0)
  } finally { await page.close() }
})
