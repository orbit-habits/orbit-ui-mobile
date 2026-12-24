import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

const goals = paginatedGoalResponseSchema.parse({
  items: [createMockGoal()], page: 1, pageSize: 100, totalCount: 1, totalPages: 1,
})
const payGate = { error: 'Pro access required', errorCode: 'PAY_GATE' }

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`Progress Pro gate in ${locale}`, () => {
    test.use({ appLocale: locale, subscriptionState: 'free' })
    const words = locale === 'pt-BR' ? ptBR : en

    for (const width of [412, 1280]) {
      test(`shows the locked window on the first response at ${width}px`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 915 })
        await context.route(`${LAYOUT_ORIGIN}${API.goals.list}?*`, (route) => route.fulfill({ json: goals }))
        const retrospectiveRoute = new RegExp(`${LAYOUT_ORIGIN}${API.habits.retrospective}(?:\\?.*)?$`)
        let requests = 0
        await context.route(retrospectiveRoute, async (route) => {
          requests += 1
          await route.fulfill({ status: 403, json: payGate })
        })
        const firstResponse = page.waitForResponse(retrospectiveRoute).then(() => performance.now())
        await page.goto('/progress', { waitUntil: 'commit' })
        const respondedAt = await firstResponse
        const unlock = page.getByRole('link', { name: words.progressScreen.window.lockedAction, exact: true })
        await expect(unlock).toBeVisible({ timeout: Math.max(1, 1000 - (performance.now() - respondedAt)) })
        expect(performance.now() - respondedAt).toBeLessThanOrEqual(1000)
        await expect(page.getByText(words.progressScreen.window.lockedBody, { exact: true })).toBeVisible()
        await expect(unlock).toHaveAttribute('href', '/upgrade?from=%2Fprogress')
        await expect(page.getByRole('progressbar')).toHaveCount(0)
        // WHY: a failed query retries queryRetryDelay(0) = 1000 ms after its failure, so a retry of this pay gate arrives inside this window. https://github.com/thomasluizon/orbit-tickets/issues/2074
        const retryWindowMs = Math.max(1, 3000 - (performance.now() - respondedAt))
        await expect(page.waitForRequest(retrospectiveRoute, { timeout: retryWindowMs })).rejects.toThrow('Timeout')
        expect(requests).toBe(1)
      })
    }
  })
}
