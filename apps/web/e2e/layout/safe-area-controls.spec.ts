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
        for (const selector of ['header.k-top :is(a[href], button)', '[data-shell-tab-bar] :is(a[href], button)', '.k-plus']) {
          // WHY: Orbit leaves the create button while the page settles, and its press area goes with it. One read takes only what the page shows at that moment. https://playwright.dev/docs/api/class-locator#locator-evaluate-all
          const boxes = await page.locator(selector).evaluateAll((controls) =>
            controls
              .map((control) => ({ control, box: control.getBoundingClientRect().toJSON() as DOMRect }))
              .filter(({ control, box }) => box.width > 0 && box.height > 0 && control.checkVisibility({ visibilityProperty: true }))
              .map(({ box }) => box))
          expect(boxes.length, selector).toBeGreaterThan(0)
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
