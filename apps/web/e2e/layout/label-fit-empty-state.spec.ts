import { expect, type Locator, type Page } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { calendarAutoSyncStateSchema, calendarEventsResponseSchema } from '@orbit/shared/types/calendar'
import { gamificationProfileSchema, retrospectiveResponseSchema, streakInfoSchema } from '@orbit/shared/types/gamification'
import { profileSchema } from '@orbit/shared/types/profile'
import { calendarMonthResponseSchema } from '@orbit/shared/types/habit'
import { emptyGoalsPageFixture, emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { gamificationProfileFixture } from '../../test-support/hermetic/mock-api/fixtures/gamification'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels } from './label-fit-contract'
import { getShellConversationEntry, waitForSettledAstraStack } from './shell-conversation-entry'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

async function expectEmptyTitle(page: Page, surface: Page | Locator, title: string, kind: 'heading' | 'caption' = 'heading') {
  const label = kind === 'heading' ? surface.getByRole('heading', { name: title, exact: true }) : surface.locator('p.k-cap').filter({ hasText: title })
  await expect(label).toHaveCount(1)
  await expect(label).toBeVisible()
  await label.evaluate((element) => element.setAttribute('data-layout-wraps', ''))
  if (kind === 'caption') await surface.getByRole('heading').evaluateAll((elements) => { for (const element of elements) element.setAttribute('data-layout-wraps', '') })
  await markRequiredLabels(label)
  await expectLabelsFit(page, surface)
  const box = await label.boundingBox()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  for (const action of await surface.locator('main button, main a[href], [data-screen] button').all()) {
    const bounds = await action.boundingBox()
    if (bounds && bounds.width > 1) expect(bounds.height).toBeGreaterThanOrEqual(44)
  }
}

for (const width of [320, 360, 384, 412]) {
  for (const locale of ['pt-BR', 'en'] as const) {
    test.describe(`EmptyState labels at ${width}px in ${locale}`, () => {
      const words = locale === 'pt-BR' ? ptBR : en
      const profile = profileSchema.parse({
        ...profileFixture, language: locale, plan: 'pro', hasProAccess: true,
        canViewGamification: true, hasGoogleConnection: true, totalXp: 1, currentStreak: 1, longestStreak: 1,
      })
      test.use({ viewport: { width, height: 915 }, appLocale: locale, subscriptionState: 'trial', layoutProfile: profile })
      test.beforeEach(async ({ context }) => {
        await setLayoutProfileSession(context, profile)
        const responses: ReadonlyArray<readonly [string, unknown]> = [
          [API.goals.list, emptyGoalsPageFixture],
          [API.gamification.profile, gamificationProfileSchema.parse({
            ...gamificationProfileFixture, totalXp: 1, currentStreak: 1, longestStreak: 1, isPro: true, achievementsLocked: false,
          })],
          [API.gamification.streak, streakInfoSchema.parse({
            currentStreak: 1, longestStreak: 1, lastActiveDate: '2026-09-04',
            freezesUsedThisMonth: 0, freezesAvailable: 0, maxFreezesPerMonth: 3,
            isFrozenToday: false, recentFreezeDates: [],
          })],
          [API.habits.calendarMonth, calendarMonthResponseSchema.parse({ habits: [], logs: {} })],
          [API.habits.retrospective, retrospectiveResponseSchema.parse({
            period: 'month', metrics: createMockRetrospectiveMetrics({ topHabits: [] }),
            narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false,
          })],
          [API.calendar.events, calendarEventsResponseSchema.parse([])],
          [API.calendar.autoSyncState, calendarAutoSyncStateSchema.parse({
            enabled: true, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true,
          })],
          [API.calendar.autoSyncSuggestions, []],
        ]
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }, { path: API.habits.list, body: emptyHabitsPageFixture }])
        for (const [path, response] of responses) {
          await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === path,
            (route) => route.fulfill({ json: response }))
        }
      })

      test('Hoje keeps its empty habit title on one line', async ({ page }) => {
        await page.goto('/')
        await waitForSettledAstraStack(page)
        await expectEmptyTitle(page, page, words.habits.emptyState)
      })

      test('Progress names empty goals and achievements on one line', async ({ page }) => {
        await page.goto('/progress/goals')
        await expectEmptyTitle(page, page, words.progressScreen.goals.empty)
        await page.goto('/progress/achievements')
        await expectEmptyTitle(page, page, words.progressScreen.achievements.empty, 'caption')
      })

      test('the empty Astra conversation keeps its invitation whole', async ({ page }) => {
        await page.goto('/')
        await waitForSettledAstraStack(page)
        await getShellConversationEntry(page, width, words).click()
        await expectEmptyTitle(page, page.getByRole('dialog', { name: 'Orbit', exact: true }), words.shell.composer.placeholder)
      })

      test('calendar import keeps its empty title whole', async ({ page }) => {
        await page.goto('/calendar?import=1')
        await expectEmptyTitle(page, page, words.calendar.noEvents)
      })
    })
  }
}
