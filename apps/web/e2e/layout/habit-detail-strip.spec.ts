import { expect } from '@playwright/test'
import { test } from './layout-test'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { openHabitPage } from './habit-page-fixture'

for (const width of [320, 412, 1024, 1352]) {
  test.describe(`habit detail ring of days at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    test('shows all thirty days inside the page with no sideways overflow', async ({ page, context }) => {
      await openHabitPage(page, context, { language: 'pt-BR' })
      const ring = page.getByRole('img', { name: ptBr.habits.detail.lastThirtyDays, exact: true })
      await expect(ring).toBeVisible()
      await expect(ring.locator('circle')).toHaveCount(30)
      const geometry = await ring.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const circles = [...element.querySelectorAll('circle')].map((circle) => circle.getBoundingClientRect())
        const scroller = element.closest('[data-shell-scroller]') ?? document.documentElement
        return {
          width: box.width, left: box.left, right: box.right, viewport: document.documentElement.clientWidth,
          outside: circles.filter((circle) => circle.left < box.left - 0.5 || circle.right > box.right + 0.5 || circle.top < box.top - 0.5 || circle.bottom > box.bottom + 0.5).length,
          overflow: scroller.scrollWidth > scroller.clientWidth,
        }
      })
      expect(geometry.outside).toBe(0)
      expect(geometry.overflow).toBe(false)
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewport)
      expect(geometry.width).toBe(width < 390 ? 190 : width < 1024 ? 225 : geometry.width)
      await page.getByRole('button', { name: ptBr.habits.detail.history, exact: true }).first().click()
      await expect(page.getByRole('dialog', { name: ptBr.habits.detail.history, exact: true })).toBeVisible()
    })
  })
}
