import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { emptyHabitsPageFixture } from '../../test-support/hermetic/mock-api/fixtures/collections'
import { createSmokeHabit } from '../support/smoke-adapters'
import { setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

for (const locale of ['en', 'pt-BR'] as const) {
  for (const width of [412, 1280]) {
    test.describe(`smoke creation from zero habits in ${locale} at ${width}px`, () => {
      test.use({
        appLocale: locale,
        viewport: { width, height: 915 },
        layoutProfile: {
          hasCreatedFirstHabit: false, hasLoggedFirstHabit: false,
          hasTriedAstra: false, hasCompletedOnboardingChecklist: false,
        },
      })

      test('creates from an empty Today without a FAB', async ({ page, context }) => {
        await setLayoutFixtureSession(context, [{ path: API.habits.list, body: emptyHabitsPageFixture }])
        await page.goto('/')
        await expect(page.locator('[data-shell-fab]')).toHaveCount(0)

        await createSmokeHabit(page, 'Smoke first habit')

        await expect(page.locator('[data-question-flow]')).toHaveCount(0)
      })
    })
  }
}
