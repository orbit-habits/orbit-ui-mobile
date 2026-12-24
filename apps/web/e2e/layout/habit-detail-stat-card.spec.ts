import { expect } from '@playwright/test'
import { test } from './layout-test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { openHabitPage } from './habit-page-fixture'

for (const width of [412, 1280]) {
  test.describe(`habit detail facts at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })
    for (const language of ['en', 'pt-BR'] as const) {
      for (const isBadHabit of [false, true]) {
        test(`keeps three facts on one line, loading and loaded, in ${language} with avoid ${isBadHabit}`, async ({ page, context }) => {
          const words = language === 'pt-BR' ? ptBR : en
          let release!: () => void
          const metricsGate = new Promise<void>((resolve) => { release = resolve })
          try {
            await openHabitPage(page, context, { language, detail: { isBadHabit, children: [] }, schedule: { isBadHabit, children: [], hasSubHabits: false }, metricsGate })
            const card = page.locator('[data-habit-detail-content] [data-habit-detail-stat-card]')
            const facts = card.locator('.k-facts > div')
            await expect(card).toBeVisible()
            await expect(card).toHaveAttribute('aria-busy', 'true')
            await expect(card).toHaveAttribute('aria-label', words.common.loading)
            await expect(facts).toHaveCount(3)
            await expect(facts.locator('dd')).toHaveText(['...', '...', '...'])
            const loading = await card.evaluate((element) => element.getBoundingClientRect().height)
            release()
            await expect(card).not.toHaveAttribute('aria-busy', 'true')
            await expect(facts.locator('dt')).toHaveText([
              isBadHabit ? words.habits.detail.daysFree : words.habits.detail.currentStreak,
              words.habits.detail.longestStreak,
              words.habits.detail.monthlyRate,
            ])
            await expect(facts.locator('dd')).toHaveText(['2', '4', '75%'])
            const geometry = await card.evaluate((element) => {
              const box = element.getBoundingClientRect()
              const style = getComputedStyle(element)
              const cells = [...element.querySelectorAll('.k-facts > div')].map((cell) => cell.getBoundingClientRect())
              const labels = [...element.querySelectorAll('dt')]
              return {
                height: box.height,
                background: style.backgroundColor, shadow: style.boxShadow, border: style.borderTopWidth, radius: style.borderTopLeftRadius,
                tops: cells.map((cell) => Math.round(cell.top)),
                inside: cells.every((cell) => cell.left >= box.left - 0.5 && cell.right <= box.right + 0.5),
                clipped: labels.some((label) => label.scrollWidth > label.clientWidth + 0.5),
                overflow: element.scrollWidth > element.clientWidth,
              }
            })
            expect(geometry.height).toBe(loading)
            expect(new Set(geometry.tops).size).toBe(1)
            expect(geometry.inside).toBe(true)
            expect(geometry.clipped).toBe(false)
            expect(geometry.overflow).toBe(false)
            expect([geometry.background, geometry.shadow, geometry.border, geometry.radius]).toEqual(['rgba(0, 0, 0, 0)', 'none', '0px', '0px'])
          } finally { release() }
        })
      }
    }
  })
}
