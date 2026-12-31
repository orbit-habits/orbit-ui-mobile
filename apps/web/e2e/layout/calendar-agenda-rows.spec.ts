import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { agendaTitles, prepareAgendaCalendar } from './calendar-agenda-fixtures'
import { chooseCalendarView } from './calendar-view-choice'
import { expectLabelsFit, markUserText } from './label-fit-contract'
import { test } from './upgrade-fixtures'

for (const width of [320, 412, 1100, 1352]) {
  for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
    const agendaRowTitles = [agendaTitles[1]!, agendaTitles[0]!, agendaTitles[2]!, agendaTitles[3]!]
    test.describe(`${locale} Agenda rows at ${width}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 915 } })
      test('orders the hours of a day (timed first, then no set time) with whole titles, one time column and 44 high targets', async ({ page, context }) => {
        await prepareAgendaCalendar(context, locale)
        await page.goto('/calendar')
        await chooseCalendarView(page, words, 'agenda')
        const agenda = page.getByTestId('calendar-agenda-view')
        const heading = agenda.getByTestId('calendar-agenda-day').first().getByRole('heading')
        const rows = agenda.locator(width >= WIDE_DESKTOP_BREAKPOINT ? 'a.k-hour[href]' : 'button.k-hour')
        await expect(rows).toHaveCount(4)
        await expect(rows.locator('.k-txt b')).toHaveText(agendaRowTitles)
        await expect(rows.locator('time')).toHaveText(['08:00', '21:00', words.calendar.timeGrid.noSetTime, words.calendar.timeGrid.noSetTime])
        await page.evaluate(async () => { await document.fonts.ready })
        await markUserText(page, agendaTitles)
        await expectLabelsFit(page, agenda)
        const headingBox = (await heading.boundingBox())!
        const geometry = await rows.evaluateAll((rows) => rows.map((row) => {
          const box = row.getBoundingClientRect()
          const time = row.querySelector('time')!.getBoundingClientRect()
          const fragments = [row.querySelector('.k-txt b [data-personal-text]')!.getBoundingClientRect()]
          const probes = [[0.5, 0.5], [0.05, 0.5], [0.95, 0.5]].map(([x, y]) => row.contains(document.elementFromPoint(box.left + box.width * x!, box.top + box.height * y!)))
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, height: box.height, timeLeft: time.left, timeRight: time.right, probes,
            whole: fragments.every((rect) => rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5),
            fragments: fragments.map((rect) => [rect.left, rect.top, rect.right, rect.bottom].map(Math.round)), timeSize: Number.parseFloat(getComputedStyle(row.querySelector('time')!).fontSize), label: row.getAttribute('aria-label') }
        }))
        expect(headingBox.y + headingBox.height).toBeLessThanOrEqual(geometry[0]!.top + 0.5)
        for (const [index, row] of geometry.entries()) {
          expect(row.height).toBeGreaterThanOrEqual(44)
          expect(row.whole, JSON.stringify(row)).toBe(true)
          expect(row.timeSize).toBeGreaterThanOrEqual(12)
          expect(row.probes).toEqual([true, true, true])
          expect(Math.abs(row.timeLeft - geometry[0]!.timeLeft)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(row.left - geometry[0]!.left)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(row.right - geometry[0]!.right)).toBeLessThanOrEqual(0.5)
          expect(row.timeRight).toBeLessThanOrEqual(row.right)
          if (index) expect(row.top).toBeGreaterThanOrEqual(geometry[index - 1]!.bottom - 0.5)
          expect(row.label).toContain(agendaRowTitles[index]!)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
      })
    })
  }
}
