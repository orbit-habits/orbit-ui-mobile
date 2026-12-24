import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { calendarDayCardDate, makeCalendarDayCardEntries, makeCalendarDayCardMonth } from '@orbit/shared/test-support/calendar-day-card-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

for (const width of [320, 412, 1352]) {
  for (const { locale, messages } of [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const) {
    const entries = makeCalendarDayCardEntries(calendarDayCardDate)
    const month = makeCalendarDayCardMonth(calendarDayCardDate)
    const profile = profileSchema.parse({ ...profileFixture, language: locale, hasProAccess: false, hasGoogleConnection: false, themePreference: 'dark', uses24HourClock: true })
    test.describe(`Day habit rows at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, appLocale: locale, colorScheme: 'dark', subscriptionState: 'free', layoutProfile: profile })
      test.beforeEach(async ({ context }) => {
        for (const [path, response] of [[API.profile.get, profile], [API.habits.calendarMonth, month]] as const) {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path, (route) => route.fulfill({ json: response }))
        }
      })

      test('keeps the rows of the day at least 50 high with whole names and times, also at large text', async ({ page }) => {
        await page.goto('/calendar')
        const panel = page.getByTestId('calendar-day-detail')
        const rows = panel.locator('.k-row')
        await expect(rows).toHaveCount(entries.length)
        for (const scale of [1, 2]) {
          await page.evaluate((scale) => { document.documentElement.style.fontSize = `${16 * scale}px` }, scale)
          await page.evaluate(async () => { await document.fonts.ready })
          await expect(async () => {
            const read = await rows.evaluateAll((rows) => rows.map((row) => {
              row.scrollIntoView({ block: 'center' })
              const box = row.getBoundingClientRect()
              const open = row.querySelector('.k-open')!
              const openBox = open.getBoundingClientRect()
              const title = row.querySelector('.k-txt b')!
              const meta = row.querySelector('.k-txt small')
              const whole = (node: Element) => {
                const range = document.createRange()
                range.selectNodeContents(node)
                return [...range.getClientRects()].filter((rect) => rect.width > 0).every((rect) => rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && rect.bottom <= box.bottom + 0.5 && rect.top >= box.top - 0.5)
              }
              return { title: title.textContent, name: open.getAttribute('aria-label'), height: box.height, openHeight: openBox.height, whole: whole(title), metaWhole: meta ? whole(meta) : true, meta: meta?.textContent ?? null,
                metaSize: meta ? Number.parseFloat(getComputedStyle(meta).fontSize) : null, hit: open.contains(document.elementFromPoint(openBox.left + 4, openBox.top + openBox.height / 2)) }
            }))
            expect(read).toHaveLength(entries.length)
            for (const entry of entries) {
              const row = read.find((candidate) => candidate.title === entry.title)!
              expect(row, entry.title).toBeDefined()
              expect(row.height).toBeGreaterThanOrEqual(50)
              expect(row.openHeight).toBeGreaterThanOrEqual(44)
              expect(row.name).toContain(entry.title)
              expect(row.whole, `${scale}x ${entry.title} whole ${JSON.stringify(row)}`).toBe(true)
              expect(row.metaWhole, `${scale}x ${entry.title} metaWhole ${JSON.stringify(row)}`).toBe(true)
              expect(row.hit, `${scale}x ${entry.title} hit ${JSON.stringify(row)}`).toBe(true)
              if (entry.dueTime) expect(row.meta).toBe(entry.dueTime)
              if (row.metaSize !== null) expect(row.metaSize).toBeGreaterThanOrEqual(12)
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `no sideways scroll at ${scale}x`).toBe(true)
          }).toPass({ timeout: 6_000 })
        }
        expect(messages.calendar.noHabitsScheduled).toBeTruthy()
      })
    })
  }
}
