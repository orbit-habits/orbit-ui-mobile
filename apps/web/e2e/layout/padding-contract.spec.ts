import { expect, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './layout-test'
import { completeInstallOnboarding } from './install-onboarding'
import { calendarDotsMonth } from './calendar-month-fixture'
import { routeProgressMonth } from './progress-month-fixture'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { expectInsideScreenMargin, expectScreenMargin } from './screen-margin'

const destinations = ['/', '/calendar', '/progress', '/progress/streak', '/progress/goals', '/progress/achievements', '/profile'] as const
const CALENDAR_CELL_BLEED = 10

async function expectOnePadding(page: Page, path: string, width: number) {
  await page.goto(path)
  await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  const title = page.locator('[data-shell-page-content] .k-ask :is(h1, h2)').filter({ visible: true })
  await expectScreenMargin(title, width)
  const content = page.locator('[data-shell-page-content] .k-scroll > *').filter({ visible: true })
  const bleed = path === '/calendar' && width < 1024 ? CALENDAR_CELL_BLEED : 0
  await expect(content.first(), path).toBeVisible()
  if (path === '/profile' && width >= 1024) await expectInsideScreenMargin(content, width)
  else await expectScreenMargin(content.first(), width, bleed)
}

for (const width of [412, 840, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test(`one screen margin on all destinations at ${width}px in ${locale}`, async ({ page, context }) => {
      const date = '2026-09-04'
      const habits = [0, 1].map((position) => makeHabitScheduleItem({
        id: `padding-habit-${position}`, title: `Habit ${position}`, position,
        children: [], hasSubHabits: false, scheduledDates: [date], dueDate: date,
      }))
      const profile = profileSchema.parse({ ...profileFixture, language: locale, currentStreak: 4, longestStreak: 9, totalXp: 150 })
      await page.setViewportSize({ width, height: 1800 })
      await completeInstallOnboarding(page)
      await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
      await setLayoutProfileSession(context, profile)
      await setLayoutFixtureSession(context, [
        { path: API.profile.get, body: profile },
        { path: API.habits.list, body: { ...emptyHabitsPageFixture, items: habits, totalCount: habits.length } },
      ])
      await routeProgressMonth(context)
      await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.calendarMonth, (route) => route.fulfill({ json: calendarDotsMonth }))
      await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: {
        items: [createMockGoal()], page: 1, pageSize: 100, totalCount: 1, totalPages: 1,
      } }))
      for (const path of destinations) await expectOnePadding(page, path, width)
    })
  }
}
