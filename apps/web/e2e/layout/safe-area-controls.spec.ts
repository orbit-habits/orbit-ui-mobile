import { expect } from '@playwright/test'
import { test } from './upgrade-fixtures'

const screens = [
  { name: 'portrait', viewport: { width: 412, height: 915 }, insets: { top: 24, bottom: 34, left: 0, right: 0 } },
  { name: 'landscape', viewport: { width: 844, height: 390 }, insets: { top: 0, bottom: 21, left: 44, right: 44 } },
] as const

for (const screen of screens) {
  for (const path of ['/', '/profile']) {
    test.describe(`safe area on ${path} in ${screen.name}`, () => {
      test.use({ appLocale: 'en', viewport: screen.viewport })

      test('keeps the header, the tab bar and the create button out of the unsafe edges', async ({ page }) => {
        const session = await page.context().newCDPSession(page)
        await session.send('Emulation.setSafeAreaInsetsOverride', { insets: screen.insets })
        await page.goto(path)
        await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/)
        await expect(page.locator('[data-shell-tab-bar]')).toBeVisible()
        await expect(page.locator('header.k-top :is(a[href], button)').first()).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const { top, bottom, left, right } = screen.insets
        const { width, height } = screen.viewport
        const selectors = ['header.k-top :is(a[href], button)', '[data-shell-tab-bar] :is(a[href], button)', '.k-plus']
        // WHY: the page still settles here: the first screen gives way to the next with a new header, and Orbit's press area comes and goes with Orbit. locator.evaluateAll finds the controls in one call and measures them in a later one, so it can measure controls that already left the page. One page.evaluate finds and measures them all in one task, which is one frame of the page, and the poll takes the first frame that shows each group. https://playwright.dev/docs/api/class-page#page-evaluate
        let looks: DOMRect[][] = []
        await expect.poll(async () => {
          looks = await page.evaluate((all) => all.map((selector) => [...document.querySelectorAll(selector)]
            .filter((control) => control.checkVisibility())
            .map((control) => control.getBoundingClientRect().toJSON() as DOMRect)), selectors)
          return Object.fromEntries(selectors.map((selector, index) => [selector, looks[index]!.length > 0]))
        }).toEqual(Object.fromEntries(selectors.map((selector) => [selector, true])))
        for (const [index, selector] of selectors.entries()) {
          const boxes = looks[index]!
          for (const box of boxes) {
            expect(box.left, `${selector} left`).toBeGreaterThanOrEqual(left)
            expect(box.right, `${selector} right`).toBeLessThanOrEqual(width - right)
            expect(box.top, `${selector} top`).toBeGreaterThanOrEqual(top)
            expect(box.bottom, `${selector} bottom`).toBeLessThanOrEqual(height - bottom)
          }
        }
      })
    })
  }
}
