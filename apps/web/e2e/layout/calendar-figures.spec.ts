import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { chooseCalendarView } from './calendar-view-choice'
import { test } from './upgrade-fixtures'

for (const width of [320, 360, 384, 412, 600, 1352]) {
  for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
    for (const view of ['month', 'range'] as const) {
      test.describe(`${locale} calendar ${view} figures at ${width}px`, () => {
        test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { timeZone: 'UTC', weekStartDay: 1 } })
        test('keeps three figures on one line, start aligned, with whole captions', async ({ page, context }) => {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
          await page.goto('/calendar')
          await chooseCalendarView(page, words, view)
          const stats = page.getByTestId('calendar-stats')
          await expect(stats).toBeVisible()
          await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
          await page.evaluate(async () => { await document.fonts.ready })
          const read = () => stats.evaluate((stats) => {
            const bounds = stats.getBoundingClientRect()
            const figures = [...stats.querySelectorAll('dl > div')].map((figure) => {
              const box = figure.getBoundingClientRect()
              const value = figure.querySelector('dd')!
              const caption = figure.querySelector('dt')!
              const lines = (node: Element) => {
                const range = document.createRange()
                range.selectNodeContents(node)
                const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
                return { count: new Set(rects.map((rect) => Math.round(rect.top))).size, whole: rects.every((rect) => rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5) }
              }
              return { left: box.left, right: box.right, top: box.top, valueLeft: value.getBoundingClientRect().left, captionLeft: caption.getBoundingClientRect().left,
                value: lines(value), caption: lines(caption), valueSize: Number.parseFloat(getComputedStyle(value).fontSize), captionSize: Number.parseFloat(getComputedStyle(caption).fontSize) }
            })
            return { left: bounds.left, right: bounds.right, figures, page: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }
          })
          await expect(async () => {
            const { left, right, figures, page: pageWidth, scroll } = await read()
            expect(figures).toHaveLength(3)
            expect(scroll).toBe(pageWidth)
            expect(figures[0]!.left).toBeGreaterThanOrEqual(left - 0.5)
            expect(figures[2]!.right).toBeLessThanOrEqual(right + 0.5)
            for (const [index, figure] of figures.entries()) {
              expect(figure.top, 'one line').toBeCloseTo(figures[0]!.top, 0)
              expect(Math.abs(figure.valueLeft - figure.left)).toBeLessThanOrEqual(0.5)
              expect(Math.abs(figure.captionLeft - figure.left)).toBeLessThanOrEqual(0.5)
              expect(figure.value.count).toBe(1)
              expect(figure.value.whole).toBe(true)
              expect(figure.caption.count).toBeLessThanOrEqual(2)
              expect(figure.caption.whole).toBe(true)
              expect(figure.captionSize).toBeGreaterThanOrEqual(12)
              if (index) expect(figure.left).toBeGreaterThanOrEqual(figures[index - 1]!.right - 0.5)
            }
          }).toPass({ timeout: 5_000 })
        })
      })
    }
  }
}
