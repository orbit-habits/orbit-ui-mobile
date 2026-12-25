import { expect, type BrowserContext, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { profileSchema } from '@orbit/shared/types/profile'
import { loadAppFonts } from '../../__tests__/support/app-fonts'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { calendarDotsMonth } from './calendar-month-fixture'
import { openHabitPage } from './habit-page-fixture'
import { completeInstallOnboarding } from './install-onboarding'
import { test } from './layout-test'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'
import { routeProgressMonth } from './progress-month-fixture'
import { readBrokenShortTexts } from './short-text-lines'

const PAGES = [
  '/', '/calendar', '/progress', '/progress/streak', '/progress/goals', '/progress/achievements',
  '/profile', '/profile/account', '/profile/preferences', '/profile/notifications', '/profile/ai',
  '/search', '/notifications', '/support', '/upgrade', '/about', '/habits/new', '/wrapped',
] as const
const TODAY = '2026-09-04'
const WINDOW = { width: 360, height: 640 }

const longProfile = (locale: 'en' | 'pt-BR') => profileSchema.parse({ ...profileFixture, language: locale, currentStreak: 365, longestStreak: 365, totalXp: 12_500 })

async function serveLongValues(page: Page, context: BrowserContext, locale: 'en' | 'pt-BR') {
  const profile = longProfile(locale)
  const habits = Array.from({ length: 6 }, (_, position) => makeHabitScheduleItem({
    id: `short-habit-${position}`, title: `Habit ${position}`, position, children: [], hasSubHabits: false, scheduledDates: [TODAY], dueDate: TODAY,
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
  await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: { items: [createMockGoal({ targetValue: 12_500, currentValue: 1_250 })], page: 1, pageSize: 100, totalCount: 1, totalPages: 1 } }))
}

async function expectShortTextsOnOneLine(page: Page) {
  await expect(page.locator('[data-page-skeleton], [aria-busy="true"]')).toHaveCount(0)
  await loadAppFonts(page)
  await expect.poll(() => page.evaluate(readBrokenShortTexts), { timeout: 10_000 }).toEqual([])
}

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`short texts at ${WINDOW.width} by ${WINDOW.height} in ${locale}`, () => {
    test.use({ viewport: WINDOW })

    for (const path of PAGES) {
      test(`${path} keeps each short text whole on one line`, async ({ page, context }) => {
        await serveLongValues(page, context, locale)
        await page.goto(path)
        await expect(page.locator('h1, [data-flow-screen]').first()).toBeAttached()
        await expectShortTextsOnOneLine(page)
      })
    }

    test('the page of a habit and its menu keep each short text whole on one line', async ({ page, context }) => {
      await completeInstallOnboarding(page)
      await openHabitPage(page, context, { language: locale, profile: { currentStreak: 365 } })
      await expectShortTextsOnOneLine(page)
      await page.locator('[aria-haspopup="menu"]').last().click()
      await expect(page.getByRole('menu')).toBeVisible()
      await expectShortTextsOnOneLine(page)
    })
  })
}

test.describe('the reader of short texts', () => {
  test('names a broken count, a broken value and a cut label, and leaves a long text and a personal text alone', async ({ page }) => {
    await page.setContent(`<div style="width:60px;font:16px sans-serif">
      <p id="count">120 dias seguidos</p>
      <p><a data-sentence-word role="button">na segunda</a></p>
      <p style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Compartilhar progresso</p>
      <p data-personal-text>Ler dez páginas</p>
      <p>Este texto é uma frase longa que pode usar mais de uma linha.</p>
      <p>1 dia</p></div>`)
    expect(await page.evaluate(readBrokenShortTexts)).toEqual([
      '"120 dias seguidos" takes 3 lines', '"na segunda" takes 2 lines', '"Compartilhar progresso" is cut',
    ])
  })
})
