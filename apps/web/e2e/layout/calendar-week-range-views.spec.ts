import { expect, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { lineGroups } from './line-groups'
import { chooseCalendarView } from './calendar-view-choice'
import { test } from './upgrade-fixtures'

const today = '2026-09-04'

async function orbitBox(page: Page) {
  return page.evaluate(() => {
    const touch = document.querySelector('.k-orbit-touch:not([hidden])')
    if (!touch) return null
    const box = touch.getBoundingClientRect()
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
  })
}

for (const width of [320, 412, 600, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} calendar week and range at ${width}px`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: { timeZone: 'UTC', weekStartDay: 1 } })
      test.beforeEach(async ({ context }) => {
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
      })

      test('week: seven strings of equal size, whole names, notes inside the wire, today marked', async ({ page }) => {
        await page.goto('/calendar')
        await chooseCalendarView(page, words, 'week')
        const strings = page.getByTestId('calendar-strings')
        await expect(strings.locator('button[data-calendar-date]')).toHaveCount(7)
        await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
        await page.evaluate(async () => { await document.fonts.ready })
        await expect(async () => {
          const week = await strings.evaluate((strings) => {
            const area = strings.getBoundingClientRect()
            const rows = [...strings.querySelectorAll<HTMLButtonElement>('button[data-calendar-date]')].map((button) => {
              const box = button.getBoundingClientRect()
              const wire = button.querySelector('.k-wire')!.getBoundingClientRect()
              const name = button.querySelector('small')!
              const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT)
              const texts: Range[] = []
              for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent?.trim()) { const text = document.createRange(); text.selectNodeContents(node); texts.push(text) }
              const rects = texts.flatMap((text) => [...text.getClientRects()].filter((rect) => rect.width > 0))
              const notes = [...button.querySelectorAll<HTMLElement>('.k-wire i:not(.k-event)')].map((note) => { const noteBox = note.getBoundingClientRect(); return noteBox.left + noteBox.width / 2 })
              return { date: button.dataset.calendarDate!, left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: box.height,
                nameWhole: rects.every((rect) => rect.left >= box.left - 0.5 && rect.right <= wire.left + 0.5), weekdayLines: Math.max(...texts.map((text) => new Set([...text.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size)),
                wire: { left: wire.left, right: wire.right }, notes, now: button.classList.contains('k-now'), pressed: button.getAttribute('aria-pressed'), hasNowMark: button.querySelector('[data-scene="wire-now"]') !== null }
            })
            const hours = [...strings.querySelectorAll('em')].map((hour) => { const box = hour.getBoundingClientRect(); return { left: box.left, right: box.right } })
            const small = [...strings.querySelectorAll<HTMLElement>('*')].filter((node) => [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()))
              .every((node) => Number.parseFloat(getComputedStyle(node).fontSize) >= 12)
            return { area: { left: area.left, right: area.right }, rows, hours, small, page: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }
          })
          expect(week.scroll).toBe(week.page)
          expect(week.small).toBe(true)
          expect(week.rows).toHaveLength(7)
          for (const [index, row] of week.rows.entries()) {
            expect(Math.abs(row.left - week.rows[0]!.left), row.date).toBeLessThanOrEqual(0.5)
            expect(Math.abs(row.right - week.rows[0]!.right), row.date).toBeLessThanOrEqual(0.5)
            expect(row.height, row.date).toBeGreaterThanOrEqual(44)
            expect(row.nameWhole, row.date).toBe(true)
            expect(row.weekdayLines, row.date).toBe(1)
            if (index) expect(row.top, row.date).toBeGreaterThanOrEqual(week.rows[index - 1]!.bottom - 0.5)
            for (const note of row.notes) { expect(note, row.date).toBeGreaterThanOrEqual(row.wire.left - 0.5); expect(note, row.date).toBeLessThanOrEqual(row.wire.right + 0.5) }
            expect(row.now, row.date).toBe(row.date === today)
            expect(row.hasNowMark, row.date).toBe(row.date === today)
          }
          const friday = week.rows.find((row) => row.date === today)!
          expect(friday.notes).toHaveLength(2)
          expect(friday.notes[0]!).toBeLessThan(friday.notes[1]!)
          for (const hour of week.hours) { expect(hour.left).toBeGreaterThanOrEqual(week.area.left - 0.5); expect(hour.right).toBeLessThanOrEqual(week.area.right + 0.5) }
        }).toPass({ timeout: 5_000 })
        if (width < 1024) {
          await expect(async () => {
            const orbit = (await orbitBox(page))!
            const rows = await strings.evaluate((strings) => [...strings.querySelectorAll<HTMLButtonElement>('button[data-calendar-date]')].map((button) => {
              const name = button.querySelector('small')!.getBoundingClientRect()
              const box = button.getBoundingClientRect()
              return { date: button.dataset.calendarDate!, name: { left: name.left, right: name.right, top: name.top, bottom: name.bottom }, top: box.top, bottom: box.bottom }
            }))
            const friday = rows.find((row) => row.date === today)!
            expect((orbit.top + orbit.bottom) / 2, JSON.stringify({ orbit, friday })).toBeGreaterThanOrEqual(friday.top - 2)
            expect((orbit.top + orbit.bottom) / 2, JSON.stringify({ orbit, friday })).toBeLessThanOrEqual(friday.bottom + 2)
            for (const row of rows) {
              if (row.date === today) continue
              const covers = orbit.left < row.name.right - 1 && orbit.right > row.name.left + 1 && orbit.top < row.name.bottom - 1 && orbit.bottom > row.name.top + 1
              expect(covers, `${row.date} name`).toBe(false)
            }
          }).toPass({ timeout: 15_000 })
        }
      })

      test('range: fourteen dots in two rows of seven on equal columns, a 44 high target for each day, today marked', async ({ page }) => {
        await page.goto('/calendar')
        await chooseCalendarView(page, words, 'range')
        const snake = page.locator('.k-snake')
        await expect(snake.locator('i')).toHaveCount(14)
        await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
        await page.evaluate(async () => { await document.fonts.ready })
        if (width < 1024) {
          await expect(async () => {
            const orbit = (await orbitBox(page))!
            const place = await snake.evaluate((snake) => {
              const dots = [...snake.querySelectorAll<HTMLElement>('i')]
              const current = dots.find((dot) => dot.classList.contains('k-now'))!.getBoundingClientRect()
              const others = dots.filter((dot) => !dot.classList.contains('k-now')).map((dot) => { const box = dot.querySelector('b')!.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom } })
              return { x: current.left + current.width / 2, top: current.top, bottom: current.bottom, others }
            })
            expect(Math.abs((orbit.left + orbit.right) / 2 - place.x), JSON.stringify({ orbit, place })).toBeLessThanOrEqual(2)
            expect(orbit.bottom, JSON.stringify({ orbit, place })).toBeLessThanOrEqual(place.bottom + 8)
            expect(orbit.bottom, JSON.stringify({ orbit, place })).toBeGreaterThanOrEqual(place.top)
            for (const other of place.others) expect(orbit.left < other.right - 1 && orbit.right > other.left + 1 && orbit.top < other.bottom - 1 && orbit.bottom > other.top + 1, JSON.stringify({ orbit, other })).toBe(false)
          }).toPass({ timeout: 15_000 })
        }
        await expect(async () => {
          const range = await snake.evaluate((snake) => {
            const area = snake.getBoundingClientRect()
            const dots = [...snake.querySelectorAll<HTMLElement>('i')].map((dot) => {
              const box = dot.getBoundingClientRect()
              const number = dot.querySelector('b')!
              const text = document.createRange()
              text.selectNodeContents(number)
              const rects = [...text.getClientRects()].filter((rect) => rect.width > 0)
              const button = dot.closest('button')!
              const all = [...snake.querySelectorAll<HTMLElement>('i')].map((one) => one.getBoundingClientRect())
              const side = Math.min(21, Math.abs(all[1]!.left - all[0]!.left) / 2 - 2)
              const now = dot.classList.contains('k-now')
              const reach = [[-side, 0], [side, 0], [0, -21], [0, 21]].map(([dx, dy]) => { const hit = document.elementFromPoint(box.left + box.width / 2 + dx!, box.top + box.height / 2 + dy!); return button.contains(hit) || (now && hit?.closest('.k-orbit-touch') !== null && hit?.closest('.k-orbit-touch') !== undefined) })
              return { label: button.getAttribute('aria-label'), x: box.left + box.width / 2, y: box.top + box.height / 2, width: box.width, height: box.height, now: dot.classList.contains('k-now'),
                whole: rects.length > 0 && rects.every((rect) => rect.left >= area.left - 0.5 && rect.right <= area.right + 0.5) && Math.abs((rects[0]!.left + rects[0]!.right) / 2 - (box.left + box.width / 2)) <= 1.5, reach }
            })
            return { area: { left: area.left, right: area.right }, dots, page: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }
          })
          expect(range.scroll).toBe(range.page)
          expect(range.dots).toHaveLength(14)
          const rows = lineGroups(range.dots, (dot) => dot.y)
          expect(rows).toHaveLength(2)
          for (const row of rows) {
            expect(row).toHaveLength(7)
            for (const dot of row) expect(Math.abs(dot.y - row[0]!.y)).toBeLessThanOrEqual(0.5)
          }
          const [first, second] = rows.map((row) => row.map((dot) => dot.x).sort((a, b) => a - b))
          for (const [index, x] of first!.entries()) expect(Math.abs(x - second![index]!)).toBeLessThanOrEqual(0.5)
          const gaps = first!.slice(1).map((x, index) => x - first![index]!)
          for (const gap of gaps) expect(Math.abs(gap - gaps[0]!)).toBeLessThanOrEqual(0.5)
          for (const dot of range.dots) {
            expect(dot.whole, dot.label ?? '').toBe(true)
            expect(dot.reach, `${dot.label} target: 44 high, a whole column wide, around the dot`).toEqual([true, true, true, true])
          }
          expect(range.dots.filter((dot) => dot.now)).toHaveLength(1)
        }).toPass({ timeout: 5_000 })
      })
    })
  }
}
