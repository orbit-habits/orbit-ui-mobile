import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { settleAnimations } from './settle-animations'

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`Calendar options rows in ${locale}`, () => {
    test.use({ appLocale: locale, subscriptionState: 'trial' })
    const words = locale === 'pt-BR' ? ptBR : en
    for (const width of [320, 360, 384, 412, 600]) {
      test(`aligns the rows of the options sheet, with one line and a 50 high floor, at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 915 })
        await page.goto('/calendar')
        await page.getByRole('button', { name: words.calendar.options, exact: true }).click()
        const dialog = page.getByRole('dialog', { name: words.common.options, exact: true })
        await expect(dialog).toBeVisible()
        await page.evaluate(async () => { await document.fonts.ready })
        await dialog.evaluate(settleAnimations)
        const labels = [words.calendar.showRecurringShort, words.calendar.monthPicker, words.calendar.legendTitle, words.calendar.calendars.title]
        const rows = []
        for (const label of labels) {
          const control = dialog.locator('button, [role="switch"], [role="checkbox"], a[href]').filter({ hasText: label }).first()
          await expect(control, label).toBeVisible()
          rows.push(await control.evaluate((control, label) => {
            const box = control.getBoundingClientRect()
            const text = [...control.querySelectorAll('*')].find((node) => node.children.length === 0 && node.textContent.trim() === label) ?? control
            const range = document.createRange()
            range.selectNodeContents(text)
            const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
            return { label, height: box.height, left: range.getBoundingClientRect().left, lines: new Set(rects.map((rect) => Math.round(rect.top))).size,
              whole: rects.every((rect) => rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5), size: Number.parseFloat(getComputedStyle(text).fontSize),
              hit: control.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)) }
          }, label))
        }
        for (const row of rows) {
          expect(row.height, row.label).toBeGreaterThanOrEqual(50)
          expect(row.lines, row.label).toBe(1)
          expect(row.whole, row.label).toBe(true)
          expect(row.hit, row.label).toBe(true)
          expect(row.size, row.label).toBeGreaterThanOrEqual(15)
          expect(Math.abs(row.left - rows[0]!.left), row.label).toBeLessThanOrEqual(1)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      })
    }
  })
}
