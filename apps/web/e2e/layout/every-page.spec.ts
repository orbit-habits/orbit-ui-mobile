import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import { loadAppFonts } from '../../__tests__/support/app-fonts'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { completeInstallOnboarding } from './install-onboarding'
import { test } from './layout-test'
import { readPageFaults } from './page-faults'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { routeProgressMonth } from './progress-month-fixture'

const PAGES = [
  '/', '/calendar', '/progress', '/progress/streak', '/progress/goals', '/progress/achievements',
  '/profile', '/profile/account', '/profile/preferences', '/profile/notifications', '/profile/ai',
  '/search', '/notifications', '/support', '/upgrade', '/about', '/habits/new',
] as const
const WINDOWS = [{ width: 360, height: 640 }, { width: 840, height: 1000 }, { width: 1280, height: 800 }]
const TODAY = '2026-09-04'

for (const viewport of WINDOWS) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`every page at ${viewport.width} by ${viewport.height} in ${locale}`, () => {
      test.use({ viewport })

      for (const path of PAGES) {
        test(`${path} cuts no word, leaves nothing outside the window and covers no control`, async ({ page, context }) => {
          const profile = profileSchema.parse({ ...profileFixture, language: locale, currentStreak: 4, longestStreak: 9, totalXp: 150 })
          const habits = Array.from({ length: 6 }, (_, position) => makeHabitScheduleItem({
            id: `page-habit-${position}`, title: position === 0 ? 'Read a longer book chapter before the evening walk with the dog' : `Habit ${position}`, position,
            children: [], hasSubHabits: false, scheduledDates: [TODAY], dueDate: TODAY,
          }))
          await completeInstallOnboarding(page)
          await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
          await setLayoutProfileSession(context, profile)
          await setLayoutFixtureSession(context, [
            { path: API.profile.get, body: profile },
            { path: API.habits.list, body: { ...emptyHabitsPageFixture, items: habits, totalCount: habits.length } },
          ])
          await routeProgressMonth(context)
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
          await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: { items: [createMockGoal()], page: 1, pageSize: 100, totalCount: 1, totalPages: 1 } }))
          await page.goto(path)
          await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached()
          await expect(page.locator('[data-page-skeleton], [aria-busy="true"]')).toHaveCount(0)
          await loadAppFonts(page)
          await expect.poll(() => page.evaluate(readPageFaults), { timeout: 10_000 }).toEqual([])
        })
      }
    })
  }
}
