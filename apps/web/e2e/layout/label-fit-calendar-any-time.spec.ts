import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { LAYOUT_FIXED_TIME } from './clock.mjs'
import { expectLabelsFit, markRequiredLabels } from './label-fit-contract'
import { setLayoutProfileSession } from './profile-session'
import { test } from './upgrade-fixtures'

const dates = Array.from({ length: 7 }, (_, index) => {
  const date = new Date(LAYOUT_FIXED_TIME)
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7 + index)
  return date.toISOString().slice(0, 10)
})
const calendarMonth = calendarMonthResponseSchema.parse({
  habits: [null, null, null, '08:00', '21:00'].map((dueTime, index) => makeHabitScheduleItem({
    id: `label-fit-${index}`, title: `Organizar as anotações e preparar a semana ${index}`, dueTime,
    children: [], hasSubHabits: false, dueDate: dates[0]!, scheduledDates: dates,
  })), logs: {},
})

for (const width of [412, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} calendar any-time label at ${width}px`, () => {
      const profile = profileSchema.parse({ ...profileFixture, language: locale, timeZone: 'UTC', weekStartDay: 1 })
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: profile })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile)
        await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth,
          (route) => route.fulfill({ json: calendarMonth }))
      })

      test('keeps the No set time label of the Agenda rows on one whole line', async ({ page }) => {
        await page.goto('/calendar')
        await page.getByRole('radio', { name: words.calendar.view.agenda, exact: true }).click()
        const agenda = page.getByTestId('calendar-agenda-view')
        const labels = agenda.locator('time').filter({ hasText: new RegExp(`^${words.calendar.timeGrid.noSetTime}$`) })
        await expect(labels.first()).toBeVisible()
        await markRequiredLabels(labels)
        await expectLabelsFit(page, agenda)
        expect(await labels.first().evaluate((element) => element.getBoundingClientRect().width)).toBeLessThanOrEqual(96)
      })
    })
  }
}
