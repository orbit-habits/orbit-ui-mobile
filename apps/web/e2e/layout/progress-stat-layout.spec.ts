import { createTranslator } from 'next-intl'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema, streakInfoSchema } from '@orbit/shared/types/gamification'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { profileSchema } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

const goals = paginatedGoalResponseSchema.parse({
  items: [createMockGoal()], page: 1, pageSize: 100, totalCount: 1, totalPages: 1,
})

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`Progress stat values in ${locale}`, () => {
    test.use({ appLocale: locale, subscriptionState: 'trial', layoutProfile: { canViewGamification: true } })
    const words = locale === 'pt-BR' ? ptBR : en
    const t = createTranslator({ locale, messages: words })

    for (const width of [412, 500, 1352, 1440]) {
      test(`keeps the repair question, its two answers and the figures on screen at ${width}px`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 915 })
        const streak = streakInfoSchema.parse({
          currentStreak: 0, longestStreak: 21, lastActiveDate: '2026-09-01',
          freezesUsedThisMonth: 1, freezesAvailable: 2, maxFreezesPerMonth: 3,
          isFrozenToday: false, recentFreezeDates: ['2026-08-31'],
          streakFreezesAccumulated: 2, maxStreakFreezesAccumulated: 3,
          daysUntilNextFreeze: 3, freezesAvailableToUse: 2, canEarnMore: true,
          isRepairAvailable: true, repairableGapDates: ['2026-09-02', '2026-09-03'],
        })
        await context.route(`${LAYOUT_ORIGIN}${API.gamification.streak}`, (route) => route.fulfill({ json: streak }))
        await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: goals }))
        const retrospective = retrospectiveResponseSchema.parse({
          period: 'month', metrics: createMockRetrospectiveMetrics(),
          narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false,
        })
        await context.route(
          (url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.retrospective,
          (route) => route.fulfill({ json: retrospective }),
        )
        await page.goto('/progress/streak')
        const question = page.getByRole('heading', { level: 1 })
        await expect(question).toBeVisible()
        const repair = page.getByRole('button', { name: words.progressScreen.streak.repairFlow.repair })
        const later = page.getByRole('button', { name: words.progressScreen.streak.repairFlow.notNow })
        await page.evaluate(() => document.fonts.ready)
        const boxes = await Promise.all([question, repair, later].map(async (target) => (await target.boundingBox())!))
        for (const box of boxes) {
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5)
        }
        expect(boxes[1]!.height).toBeGreaterThanOrEqual(44)
        expect(boxes[2]!.height).toBeGreaterThanOrEqual(44)
        expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height)
        await later.click()
        const figures = page.locator('.k-facts dd')
        await expect(figures).toHaveCount(3)
        await page.evaluate(() => document.fonts.ready)
        expect(await figures.evaluateAll((elements) => elements.map((value) => {
          const box = value.parentElement!.getBoundingClientRect()
          const text = value.getBoundingClientRect()
          return { fontSize: getComputedStyle(value).fontSize, inside: text.left >= box.left && text.right <= box.right, right: box.right }
        }))).toEqual(expect.arrayContaining([expect.objectContaining({ fontSize: '24px', inside: true })]))
        await page.getByRole('button', { name: t('progressScreen.streak.freezesCount', { banked: streak.streakFreezesAccumulated, ceiling: streak.maxStreakFreezesAccumulated }), exact: true }).click()
        const details = page.getByRole('dialog', { name: words.progressScreen.streak.freezes, exact: true })
        await expect(details.getByRole('group', { name: words.progressScreen.streak.legend, exact: true })).toBeVisible()
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      })

      test(`keeps the figure values at the same size and the top habit in a row at ${width}px`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 915 })
        const profile = profileSchema.parse({
          ...profileFixture, language: locale, plan: 'pro', hasProAccess: true,
          isTrialActive: true, trialEndsAt: '2026-09-18T12:00:00Z', canViewGamification: true,
        })
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: goals }))
        const metrics = createMockRetrospectiveMetrics({
          completionRate: 38,
          activeDays: 2,
          weeklyConsistency: [100, 0, 0, 0, 0, 0, 0],
        })
        const topHabit = metrics.topHabits[0]!
        const response = retrospectiveResponseSchema.parse({
          period: 'month',
          metrics: { ...metrics, topHabits: [{ ...topHabit, name: 'Caminhar' }] },
          narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
          fromCache: false,
        })
        await context.route(
          (url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.retrospective,
          (route) => route.fulfill({ json: response }),
        )
        await page.goto('/progress')
        const values = page.locator('[data-shell-page-content] .k-facts dd')
        await expect(values).toHaveText(['38%', words.dates.daysAbbreviated.monday])
        const habitTitle = page.getByText('Caminhar', { exact: true })
        await expect(habitTitle).toBeVisible()
        await expect(page.getByText(words.progressScreen.window.topHabit, { exact: true })).toBeVisible()
        const titleBox = (await habitTitle.boundingBox())!
        expect(titleBox.x).toBeGreaterThanOrEqual(0)
        expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(width + 0.5)
        await page.evaluate(() => document.fonts.ready)
        const geometry = await values.evaluateAll((elements) => elements.map((value) => {
          const tile = value.parentElement!
          const valueBounds = value.getBoundingClientRect()
          const tileBounds = tile.getBoundingClientRect()
          return {
            fontSize: getComputedStyle(value).fontSize,
            scrollWidth: value.scrollWidth,
            clientWidth: value.clientWidth,
            inside: valueBounds.left >= tileBounds.left && valueBounds.right <= tileBounds.right
              && valueBounds.top >= tileBounds.top && valueBounds.bottom <= tileBounds.bottom,
          }
        }))
        expect(geometry.map((value) => value.fontSize)).toEqual(['24px', '24px'])
        for (const value of geometry) {
          expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth)
          expect(value.inside).toBe(true)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      })
    }
  })
}
