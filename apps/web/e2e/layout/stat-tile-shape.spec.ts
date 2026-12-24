import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema, streakInfoSchema } from '@orbit/shared/types/gamification'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

const streak = streakInfoSchema.parse({
  currentStreak: 7, longestStreak: 21, lastActiveDate: '2026-09-04',
  freezesUsedThisMonth: 1, freezesAvailable: 2, maxFreezesPerMonth: 3,
  isFrozenToday: false, recentFreezeDates: [],
  streakFreezesAccumulated: 2, maxStreakFreezesAccumulated: 3,
  daysUntilNextFreeze: 3, freezesAvailableToUse: 2, canEarnMore: true,
  isRepairAvailable: false, repairableGapDates: [],
})
const goals = paginatedGoalResponseSchema.parse({
  items: [createMockGoal()], page: 1, pageSize: 100, totalCount: 1, totalPages: 1,
})
const retrospective = retrospectiveResponseSchema.parse({
  period: 'month', metrics: createMockRetrospectiveMetrics({ weeklyConsistency: [100, 0, 0, 0, 0, 0, 0] }),
  narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false,
})

async function factGeometry(facts: Locator) {
  return facts.evaluateAll((lists) => lists.flatMap((list) => [...list.children].map((fact) => {
    const bounds = fact.getBoundingClientRect()
    const value = fact.children[0]!.getBoundingClientRect()
    const labelNode = fact.children[1]!
    const label = labelNode.getBoundingClientRect()
    return {
      top: bounds.top, height: bounds.height, right: bounds.right, viewport: document.documentElement.clientWidth,
      valueStart: value.left - bounds.left, labelStart: label.left - bounds.left,
      gap: label.top - value.bottom, labelWhole: labelNode.scrollWidth <= labelNode.clientWidth,
    }
  })))
}

function expectFactShape(geometry: Awaited<ReturnType<typeof factGeometry>>) {
  expect(geometry.length).toBeGreaterThanOrEqual(2)
  for (const fact of geometry) {
    expect(Math.abs(fact.valueStart)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(fact.labelStart)).toBeLessThanOrEqual(0.5)
    expect(fact.gap).toBeGreaterThanOrEqual(-0.5)
    expect(fact.gap).toBeLessThanOrEqual(8)
    expect(fact.labelWhole).toBe(true)
    expect(fact.right).toBeLessThanOrEqual(fact.viewport + 0.5)
    for (const sibling of geometry.filter((candidate) => Math.abs(candidate.top - fact.top) <= 0.5)) {
      expect(Math.abs(fact.height - sibling.height)).toBeLessThanOrEqual(0.5)
    }
  }
}

for (const locale of ['pt-BR', 'en'] as const) {
  test.describe(`Facts shape in ${locale}`, () => {
    test.use({ appLocale: locale, subscriptionState: 'stripe', layoutProfile: { canViewGamification: true } })

    for (const width of [320, 412, 1280]) {
      test(`keeps the figures of Progress and Streak at the start edge, whole and level at ${width}px`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 915 })
        await context.route(`${LAYOUT_ORIGIN}${API.gamification.streak}`, (route) => route.fulfill({ json: streak }))
        await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: goals }))
        await context.route(
          (url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.retrospective,
          (route) => route.fulfill({ json: retrospective }),
        )
        for (const path of ['/progress', '/progress/streak']) {
          await page.goto(path)
          const facts = page.locator('.k-facts')
          await expect(facts.first()).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          expectFactShape(await factGeometry(facts))
        }
      })
    }
  })
}
