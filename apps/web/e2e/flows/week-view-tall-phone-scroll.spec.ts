import type { Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test, expect } from './support'

test.use({ viewport: { width: 412, height: 915 } })

function scrollOwners(day: Locator) {
  return day.evaluate((element) => {
    const owners: string[] = []
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const overflow = getComputedStyle(parent).overflowY
      if ((overflow === 'auto' || overflow === 'scroll') && parent.scrollHeight > parent.clientHeight + 1) {
        owners.push(parent.dataset.testid ?? parent.tagName.toLowerCase())
      }
    }
    return owners
  })
}

for (const [language, texts] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the week fits above the tab bar with one scroll owner on a tall phone (${language})`, async ({ page }) => {
      await page.goto('/calendar')
      await page.getByRole('radio', { name: texts.calendar.view.week, exact: true }).click()

      const strings = page.getByTestId('calendar-strings')
      const days = strings.getByRole('button')
      const tabBar = page.locator('[data-shell-tab-bar]')

      await expect(days).toHaveCount(7)
      await expect.poll(async () => (await scrollOwners(days.first())).length).toBeLessThanOrEqual(1)

      const stringsBox = (await strings.boundingBox())!
      const tabBox = (await tabBar.boundingBox())!
      expect(stringsBox.height).toBeGreaterThan(300)
      expect(stringsBox.y + stringsBox.height).toBeLessThanOrEqual(tabBox.y)

      await page.locator('main').evaluate((node) => { node.scrollTop = node.scrollHeight })
      await expect(days.first()).toBeInViewport({ ratio: 1 })
      await expect(days.last()).toBeInViewport({ ratio: 1 })
    })
  })
}
