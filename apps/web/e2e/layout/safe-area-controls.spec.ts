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
        await page.evaluate(() => document.fonts.ready)
        const { top, bottom, left, right } = screen.insets
        const { width, height } = screen.viewport
        for (const selector of ['header.k-top :is(a[href], button)', '[data-shell-tab-bar] :is(a[href], button)', '.k-plus']) {
          const controls = page.locator(selector).filter({ visible: true })
          expect(await controls.count(), selector).toBeGreaterThan(0)
          for (const control of await controls.all()) {
            const box = (await control.boundingBox())!
            expect(box.x, `${selector} left`).toBeGreaterThanOrEqual(left)
            expect(box.x + box.width, `${selector} right`).toBeLessThanOrEqual(width - right)
            expect(box.y, `${selector} top`).toBeGreaterThanOrEqual(top)
            expect(box.y + box.height, `${selector} bottom`).toBeLessThanOrEqual(height - bottom)
          }
        }
      })
    })
  }
}
