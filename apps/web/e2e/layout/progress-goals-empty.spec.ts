import { createTranslator } from 'next-intl'
import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import {
  matchesProgressGoalsRequest, progressGoalsEmptyGamification, progressGoalsEmptyPage,
  progressGoalsEmptyProfile, progressGoalsEmptyStreak,
} from './progress-goals-empty-fixtures'

async function expectInsideViewport(target: Locator, width: number, minHeight: number) {
  await expect(target).toBeVisible()
  const box = (await target.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(minHeight)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5)
}

for (const locale of ['pt-BR', 'en'] as const) {
  const words = locale === 'pt-BR' ? ptBR : en
  const t = createTranslator({ locale, messages: words })
  for (const mode of ['dark', 'light'] as const) {
    for (const viewport of [{ width: 1352, height: 706 }, { width: 1100, height: 706 }, { width: 412, height: 915 }]) {
      test.describe(`Progress goals in ${locale} ${mode} at ${viewport.width}`, () => {
        test.use({ appLocale: locale, subscriptionState: 'trial', layoutProfile: { ...progressGoalsEmptyProfile, language: locale, themePreference: mode }, viewport, colorScheme: mode })
        test('keeps the empty goals action and the filter message on screen, and the legend in freeze details', async ({ page, context }) => {
          await context.route(`${LAYOUT_ORIGIN}${API.gamification.profile}`, (route) => route.fulfill({ json: progressGoalsEmptyGamification }))
          await context.route(`${LAYOUT_ORIGIN}${API.gamification.streak}`, (route) => route.fulfill({ json: progressGoalsEmptyStreak }))
          let goalPage = progressGoalsEmptyPage
          await context.route(matchesProgressGoalsRequest, (route) => route.fulfill({ json: goalPage }))
          await page.goto('/progress/goals')
          await expect(page.locator('html')).toHaveClass(new RegExp(mode))
          const create = page.getByRole('button', { name: words.progressScreen.goals.createAction })
          await expect(page.getByText(words.progressScreen.goals.empty, { exact: true })).toBeVisible()
          await expectInsideViewport(create, viewport.width, 44)
          await expect(page.locator('[data-empty-state]')).toHaveCount(0)
          await page.goto('/progress/streak')
          await page.getByRole('button', { name: t('progressScreen.streak.freezesCount', { banked: progressGoalsEmptyStreak.streakFreezesAccumulated, ceiling: progressGoalsEmptyStreak.maxStreakFreezesAccumulated }), exact: true }).click()
          const details = page.getByRole('dialog', { name: words.progressScreen.streak.freezes, exact: true })
          const legend = details.getByRole('group', { name: words.progressScreen.streak.legend, exact: true })
          await expect(legend).toBeVisible()
          await expect(legend.getByText(words.progressScreen.streak.active, { exact: true })).toBeVisible()
          await expect(legend.getByText(words.progressScreen.streak.frozen, { exact: true })).toBeVisible()
          await expect(legend.getByText(words.progressScreen.streak.missed, { exact: true })).toBeVisible()
          await page.keyboard.press('Escape')
          await expect(details).toHaveCount(0)
          await expect(page.getByRole('button', { name: t('progressScreen.streak.freezesCount', { banked: progressGoalsEmptyStreak.streakFreezesAccumulated, ceiling: progressGoalsEmptyStreak.maxStreakFreezesAccumulated }), exact: true })).toBeFocused()
          goalPage = paginatedGoalResponseSchema.parse({ ...progressGoalsEmptyPage, items: [createMockGoal()], totalCount: 1, totalPages: 1 })
          await page.goto('/progress/goals')
          const section = page.getByRole('region', { name: words.progressScreen.sections.goals })
          const well = section.locator('[data-goals-empty]')
          await section.getByRole('radio', { name: words.progressScreen.goals.completed, exact: true }).click()
          await expect(well.locator('p')).toHaveText(words.progressScreen.goals.filterEmpty)
          await expectInsideViewport(well.getByRole('button', { name: words.progressScreen.goals.clearFilter }), viewport.width, 44)
          await well.getByRole('button', { name: words.progressScreen.goals.clearFilter }).click()
          await expect(well).toHaveCount(0)
          await expect(section).toContainText(goalPage.items[0]!.title)
        })
      })
    }
  }
}
