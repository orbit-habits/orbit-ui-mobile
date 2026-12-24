import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { test } from './upgrade-fixtures'

for (const width of [320, 412, 840, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} calendar month loading at ${width}px`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { timeZone: 'UTC', weekStartDay: 1 } })
      test('keeps the top line and the weekday letters where they are when the month lands', async ({ page, context }) => {
        let release = () => {}
        const pending = new Promise<void>((resolve) => { release = resolve })
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, async (route) => { await pending; await route.fulfill({ json: calendarDotsMonth }) })
        const read = (grid: string) => page.evaluate(async (grid) => {
          await document.fonts.ready
          const box = (element: Element) => { const bounds = element.getBoundingClientRect(); return [bounds.left, bounds.top, bounds.width, bounds.height].map((value) => Math.round(value * 2) / 2) }
          return { top: box(document.querySelector('header.k-top')!), views: box(document.querySelector('header.k-top [data-segmented-control]')!), letters: [...document.querySelectorAll(grid)].map(box), months: document.querySelectorAll('[data-testid="calendar-grid"]').length }
        }, grid)
        try {
          await page.goto('/calendar')
          await expect(page.locator('[data-page-skeleton="month"]')).toBeVisible()
          await expect(page.getByTestId('calendar-grid')).toHaveCount(0)
          await expect(page.locator('[data-page-skeleton="month"]').getByText(words.calendar.loading, { exact: true }).or(page.getByRole('progressbar').or(page.locator('[aria-busy="true"]'))).first()).toBeAttached()
          const loading = await read('[data-page-skeleton="month"] small')
          expect(loading.letters).toHaveLength(7)
          release()
          await expect(page.getByTestId('calendar-grid')).toBeVisible()
          await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
          const loaded = await read('[data-testid="calendar-grid"] small')
          expect(loaded.top).toEqual(loading.top)
          expect(loaded.views).toEqual(loading.views)
          for (const [index, letter] of loaded.letters.entries()) {
            expect(Math.abs(letter[0]! + letter[2]! / 2 - (loading.letters[index]![0]! + loading.letters[index]![2]! / 2)), `weekday ${index} centre`).toBeLessThanOrEqual(1)
            expect(Math.abs(letter[1]! - loading.letters[index]![1]!), `weekday ${index} top`).toBeLessThanOrEqual(1)
          }
        } finally { release() }
      })
    })
  }
}
