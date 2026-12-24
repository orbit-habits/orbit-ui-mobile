import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { progressStreakStates } from '@orbit/shared/__tests__/progress-streak-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'
import { setLayoutFixtureSession } from './profile-session'
import {
  progressGoalsEmptyGamification, progressGoalsEmptyProfile,
} from './progress-goals-empty-fixtures'

for (const locale of ['en', 'pt-BR'] as const) {
  for (const width of [412, 1352]) {
    test.describe(`Streak loading frame in ${locale} at ${width}`, () => {
      test.use({ appLocale: locale, subscriptionState: 'trial', layoutProfile: { ...progressGoalsEmptyProfile, language: locale },
        viewport: { width, height: 915 } })
      for (const { name, streak: response } of progressStreakStates) {
        test(`keeps the header where it was after delayed ${name}`, async ({ page, context }) => {
          await setLayoutFixtureSession(context, [
            { path: API.gamification.profile, body: progressGoalsEmptyGamification },
            { path: API.gamification.streak, body: response },
          ])
          let releaseStreak!: () => void
          const streakGate = new Promise<void>((resolve) => { releaseStreak = resolve })
          await context.route(`${LAYOUT_ORIGIN}${API.gamification.streak}`, async (route) => {
            await streakGate
            await route.continue()
          })
          try {
            await page.goto('/progress/streak')
            const words = locale === 'en' ? en : ptBR
            const skeleton = page.locator('[data-page-skeleton="settings"]')
            const header = page.locator('header.k-top')
            await expect(skeleton).toBeVisible()
            await expect(header).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            const readHeader = () => header.evaluate((element) => {
              const box = element.getBoundingClientRect()
              return { top: box.top, left: box.left, width: box.width, height: box.height }
            })
            let before = await readHeader()
            await expect.poll(async () => {
              const now = await readHeader()
              const steady = now.width > 0 && JSON.stringify(now) === JSON.stringify(before)
              before = now
              return steady
            }, { timeout: 10_000 }).toBe(true)
            releaseStreak()
            await expect(skeleton).toHaveCount(0, { timeout: 15_000 })
            await expect(header).toBeVisible()
            expect(await readHeader()).toEqual(before)
            await expect(page.getByRole('button', { name: words.progressScreen.back })).toBeVisible()
          } finally { releaseStreak() }
        })
      }
    })
  }
}
