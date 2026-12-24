import { createTranslator } from 'next-intl'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockAchievement } from '@orbit/shared/__tests__/factories'
import { gamificationProfileSchema } from '@orbit/shared/types/gamification'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { gamificationProfileFixture } from '../../test-support/hermetic/mock-api/fixtures/gamification'
import { LAYOUT_ORIGIN } from '../support/env'
import { test } from './upgrade-fixtures'

const ids = ['first_orbit', 'liftoff', 'mission_control', 'onboarding_complete', 'week_warrior', 'fortnight_focus', 'monthly_master']
const achievements = ids.map((id, index) => createMockAchievement({ id, isEarned: index < 5 }))
const gamification = gamificationProfileSchema.parse({
  ...gamificationProfileFixture,
  isPro: true,
  achievementsLocked: false,
  achievementsEarned: 5,
  achievementsTotal: achievements.length,
  achievements,
})

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`Achievement grid in ${locale}`, () => {
    test.use({ appLocale: locale, subscriptionState: 'stripe', layoutProfile: { canViewGamification: true }, colorScheme: 'dark' })
    const words = locale === 'pt-BR' ? ptBR : en
    const t = createTranslator({ locale, messages: words })

    for (const width of [320, 412, 600, 840, 1100, 1352]) {
      test(`keeps the medals in three equal columns with whole names at ${width}px`, async ({ page, context }) => {
        await page.setViewportSize({ width, height: 915 })
        await context.route(`${LAYOUT_ORIGIN}${API.gamification.profile}`, (route) => route.fulfill({ json: gamification }))
        await page.goto('/progress/achievements')
        const medals = page.locator('.k-medals')
        const tiles = medals.locator('[data-scene="medal"]')
        await expect(tiles).toHaveCount(5)
        await expect(tiles.first()).toHaveAccessibleName(t('progressScreen.achievements.earnedState', { name: words.gamification.achievements.first_orbit.name }))
        await page.evaluate(() => document.fonts.ready)
        await expect(async () => {
          const geometry = await tiles.evaluateAll((elements) => {
            const grid = elements[0]!.parentElement!.getBoundingClientRect()
            return {
              grid: { left: grid.left, right: grid.right },
              tiles: elements.map((element) => {
                const box = element.getBoundingClientRect()
                const name = element.querySelector('b')!
                return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width,
                  nameWhole: name.scrollWidth <= name.clientWidth + 1, nameInside: name.getBoundingClientRect().right <= box.right + 0.5 }
              }),
            }
          })
          const rows = [geometry.tiles.slice(0, 3), geometry.tiles.slice(3)]
          expect(new Set(geometry.tiles.map((tile) => Math.round(tile.left))).size).toBe(3)
          expect(Math.abs(rows[0]![0]!.left - geometry.grid.left)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(rows[0]![2]!.right - geometry.grid.right)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(rows[1]![0]!.left - rows[0]![0]!.left)).toBeLessThanOrEqual(0.5)
          expect(Math.abs(rows[1]![1]!.left - rows[0]![1]!.left)).toBeLessThanOrEqual(0.5)
          for (const tile of geometry.tiles) {
            expect(Math.abs(tile.width - geometry.tiles[0]!.width)).toBeLessThanOrEqual(0.5)
            expect(tile.nameWhole).toBe(true)
            expect(tile.nameInside).toBe(true)
            expect(tile.right).toBeLessThanOrEqual(width + 0.5)
          }
          expect(Math.abs(rows[0]![1]!.top - rows[0]![0]!.top)).toBeLessThanOrEqual(0.5)
          expect(rows[1]![0]!.top).toBeGreaterThanOrEqual(rows[0]![0]!.bottom)
        }).toPass()
      })
    }
  })
}
