import { expect, type Locator } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { expectInsideScreenMargin, expectScreenMargin } from './screen-margin'

const goals = paginatedGoalResponseSchema.parse({
  items: [createMockGoal(), createMockGoal({ id: 'goal-2', title: 'Walk', position: 1 })],
  page: 1, pageSize: 100, totalCount: 2, totalPages: 1,
})

const expectMargin = (target: Locator, width: number) => width < 1024 ? expectScreenMargin(target, width) : expectInsideScreenMargin(target, width)

for (const width of [1352, 1100, 840, 412, 360]) {
  for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
    test.describe(`${locale} Progress gutter at ${width}px`, () => {
      test.use({ viewport: { width, height: 900 } })

      test('keeps the figures, the goals and the streak at the margin of the screen', async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        const profile = profileSchema.parse({
          ...profileFixture, language: locale, currentStreak: 4, longestStreak: 9, totalXp: 150,
        })
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: goals }))

        await page.goto('/progress')
        await expect(page.locator('[data-shell-pinned-slot]')).toHaveCount(0)
        await expect(page.getByRole('group', { name: messages.progressScreen.window.chartLabel })).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await expectMargin(page.locator('[data-shell-page-content] .k-facts'), width)
        await expectMargin(page.locator('[data-shell-page-content] .k-cell'), width)

        await page.goto('/progress/goals')
        await expect(page.locator('[data-goal-id]').first()).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await expectMargin(page.getByRole('region', { name: messages.progressScreen.sections.goals }).getByRole('radiogroup'), width)
        await expectMargin(page.locator('[data-goal-id]'), width)

        await page.goto('/progress/streak')
        await expect(page.locator('.k-huge')).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        await expectMargin(page.locator('.k-huge'), width)
        await expectMargin(page.locator('.k-strip').first(), width)
      })
    })
  }
}
