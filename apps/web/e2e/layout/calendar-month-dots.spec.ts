import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { lineGroups } from './line-groups'
import { test } from './upgrade-fixtures'

const today = '2026-09-04'

for (const width of [320, 360, 412, 600, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} calendar month at ${width}px`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { timeZone: 'UTC', weekStartDay: 1 } })
      test.beforeEach(async ({ context, page }) => {
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
        await page.goto('/calendar')
        await expect(page.getByTestId('calendar-grid')).toBeVisible()
        await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
        await page.evaluate(async () => { await document.fonts.ready })
      })

      test('keeps seven equal columns, the circles of a week on one line, whole numbers and 44 high targets', async ({ page }) => {
        const grid = page.getByTestId('calendar-grid')
        await expect(async () => {
          const month = await grid.evaluate((grid) => {
            const box = grid.getBoundingClientRect()
            const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').map(Number.parseFloat)
            const fits = (node: Element, within: DOMRect) => {
              const range = document.createRange()
              range.selectNodeContents(node)
              const rects = [...range.getClientRects()].filter((rect) => rect.width > 0)
              return { lines: new Set(rects.map((rect) => Math.round(rect.top))).size, whole: rects.every((rect) => rect.left >= within.left - 0.5 && rect.right <= within.right + 0.5 && rect.top >= within.top - 0.5 && rect.bottom <= within.bottom + 0.5) }
            }
            const days = [...grid.querySelectorAll<HTMLButtonElement>('[data-calendar-date]')].map((button) => {
              const bounds = button.getBoundingClientRect()
              const dot = button.querySelector('i')!.getBoundingClientRect()
              const number = button.querySelector('b')!
              const probes = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]].map(([x, y]) => { const hit = document.elementFromPoint(bounds.left + bounds.width * x!, bounds.top + bounds.height * y!); return button.contains(hit) || (button.getAttribute('aria-current') === 'date' && hit?.classList.contains('k-orbit-touch') === true) })
              return { date: button.dataset.calendarDate!, left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height, dotX: dot.left + dot.width / 2, dotY: dot.top + dot.height / 2,
                number: fits(number, bounds), numberSize: Number.parseFloat(getComputedStyle(number).fontSize), probes }
            })
            const labels = [...grid.querySelectorAll('small')].map((label, index) => {
              const bounds = label.getBoundingClientRect()
              return { ...fits(label, bounds), left: bounds.left, width: bounds.width, size: Number.parseFloat(getComputedStyle(label).fontSize), index }
            })
            return { left: box.left, right: box.right, columns, days, labels, page: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }
          })
          expect(month.columns).toHaveLength(7)
          for (const column of month.columns) expect(Math.abs(column - month.columns[0]!)).toBeLessThanOrEqual(0.5)
          expect(month.scroll).toBe(month.page)
          expect(month.left).toBeGreaterThanOrEqual(-0.5)
          expect(month.right).toBeLessThanOrEqual(month.page + 0.5)
          expect(month.labels).toHaveLength(7)
          for (const label of month.labels) { expect(label.lines).toBe(1); expect(label.whole).toBe(true); expect(label.size).toBeGreaterThanOrEqual(12) }
          expect(month.days.length).toBeGreaterThanOrEqual(28)
          for (const week of lineGroups(month.days, (day) => day.top)) {
            for (const day of week) expect(Math.abs(day.dotY - week[0]!.dotY), `${day.date} circle line`).toBeLessThanOrEqual(0.5)
            for (const day of week) expect(Math.abs(day.width - month.columns[0]!), `${day.date} column`).toBeLessThanOrEqual(0.5)
          }
          const columnOf = (day: { left: number }) => Math.round((day.left - month.left) / month.columns[0]!)
          for (const day of month.days) {
            const same = month.days.filter((other) => columnOf(other) === columnOf(day))
            expect(Math.abs(day.dotX - same[0]!.dotX), `${day.date} column line`).toBeLessThanOrEqual(0.5)
            expect(day.height, day.date).toBeGreaterThanOrEqual(44)
            expect(day.probes, `${day.date} target`).toEqual([true, true, true, true, true])
            expect(day.number.lines, `${day.date} number`).toBe(1)
            expect(day.number.whole, `${day.date} number`).toBe(true)
            expect(day.numberSize).toBeGreaterThanOrEqual(12)
          }
        }).toPass({ timeout: 5_000 })
      })

      test('fills the circle of today with the accent, and draws a ring only for a day that had habits, as long as the part that is done', async ({ page }) => {
        const grid = page.getByTestId('calendar-grid')
        await expect(grid.locator('[aria-current="date"]')).toHaveCount(1)
        const current = grid.getByTestId(`calendar-day-select-${today}`)
        await expect(current).toHaveAttribute('aria-current', 'date')
        const paint = await grid.evaluate((grid, today) => {
          const probe = document.createElement('span')
          probe.style.transition = 'none'
          grid.append(probe)
          const color = (token: string) => { probe.style.color = `var(${token})`; probe.style.backgroundColor = `var(${token})`; return getComputedStyle(probe).backgroundColor }
          const tokens = { primary: color('--primary'), onPrimary: color('--fg-on-primary'), strong: color('--fg-1'), quiet: color('--fg-3') }
          probe.remove()
          const read = (date: string) => {
            const button = grid.querySelector(`[data-calendar-date="${date}"]`)!
            const number = getComputedStyle(button.querySelector('b')!)
            return { dot: getComputedStyle(button.querySelector('i')!).backgroundColor, number: number.color, weight: Number(number.fontWeight) }
          }
          return { tokens, today: read(today), other: read('2026-09-05') }
        }, today)
        await expect.poll(() => grid.evaluate((grid, today) => { const dot = grid.querySelector(`[data-calendar-date="${today}"]`)!; return `${getComputedStyle(dot.querySelector('i')!).backgroundColor} in ${dot.className}` }, today)).toContain(paint.tokens.primary)
        expect(paint.today.number).toBe(paint.tokens.onPrimary)
        expect(paint.today.weight).toBeGreaterThanOrEqual(600)
        expect(paint.other.dot).not.toBe(paint.tokens.primary)
        expect(paint.other.weight).toBeLessThan(600)
        expect(paint.other.number).toBe(paint.tokens.quiet)
        const rings = await grid.evaluate((grid, dates) => dates.map((date) => {
          const circles = [...grid.querySelectorAll(`[data-calendar-date="${date}"] svg circle`)]
          return circles.length === 0 ? 'no ring' : circles.length === 1 ? 'a track' : `${circles[1]!.getAttribute('stroke-dasharray')!.split(' ')[0]} of 100`
        }), ['2026-09-01', '2026-09-02', '2026-09-03', today, '2026-09-05', '2026-09-08'])
        expect(rings).toEqual(['no ring', '100 of 100', '50 of 100', 'no ring', 'no ring', 'no ring'])
        await expect(current).toHaveAccessibleName(new RegExp(words.calendar.dayCell.today.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
      })

      test('lets Orbit stand on the circle of today and cover no number of another day', async ({ page }) => {
        const entry = page.getByRole('button', { name: words.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first()
        test.skip(width >= 1024, 'On a wide window the conversation opens from the menu row, and Orbit has no touch target of its own.')
        await expect(entry).toBeVisible()
        await expect(async () => {
          const place = await page.evaluate(({ today }) => {
            const orbit = document.querySelector('.k-orbit-touch:not([hidden])')!.getBoundingClientRect()
            const grid = document.querySelector('[data-testid="calendar-grid"]')!
            const dot = grid.querySelector(`[data-calendar-date="${today}"] i`)!.getBoundingClientRect()
            const numbers = [...grid.querySelectorAll('[data-calendar-date]')].filter((button) => (button as HTMLElement).dataset.calendarDate !== today)
              .map((button) => ({ date: (button as HTMLElement).dataset.calendarDate!, box: button.querySelector('b')!.getBoundingClientRect() }))
            const overlaps = numbers.filter(({ box }) => orbit.left < box.right - 1 && orbit.right > box.left + 1 && orbit.top < box.bottom - 1 && orbit.bottom > box.top + 1).map(({ date }) => date)
            return { orbit: { left: orbit.left, right: orbit.right, top: orbit.top, bottom: orbit.bottom }, dot: { x: dot.left + dot.width / 2, top: dot.top, bottom: dot.bottom }, overlaps }
          }, { today })
          expect(place.overlaps).toEqual([])
          expect(Math.abs((place.orbit.left + place.orbit.right) / 2 - place.dot.x), JSON.stringify(place)).toBeLessThanOrEqual(2)
          expect(place.orbit.bottom, JSON.stringify(place)).toBeLessThanOrEqual(place.dot.bottom + 8)
          expect(place.orbit.bottom, JSON.stringify(place)).toBeGreaterThanOrEqual(place.dot.top)
        }).toPass({ timeout: 8_000 })
      })
    })
  }
}
