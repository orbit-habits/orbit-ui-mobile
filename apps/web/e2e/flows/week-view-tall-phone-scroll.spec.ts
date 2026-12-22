import type { Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test, expect } from './support'

test.use({ viewport: { width: 412, height: 915 } })

function scrollOwners(hour: Locator) {
  return hour.evaluate((element) => {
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

      const grid = page.getByTestId('calendar-time-grid')
      const scroller = page.getByTestId('time-grid-hour-scroller')
      const headers = page.getByTestId('time-grid-col-header')
      const hours = page.getByTestId('time-grid-hour-label')
      const tabBar = page.locator('[data-shell-tab-bar]')

      await expect(headers.first()).toBeVisible()
      await expect.poll(() => scrollOwners(hours.first())).toEqual(['time-grid-hour-scroller'])

      const gridBox = (await grid.boundingBox())!
      const tabBox = (await tabBar.boundingBox())!
      expect(gridBox.height).toBeGreaterThan(400)
      expect(gridBox.y + gridBox.height).toBeLessThanOrEqual(tabBox.y)

      await scroller.evaluate((node) => { node.scrollTo(0, node.scrollHeight) })
      const headerBox = (await headers.first().boundingBox())!
      expect(Math.abs(headerBox.y - gridBox.y)).toBeLessThanOrEqual(2)
      await expect(headers.first()).toBeInViewport({ ratio: 1 })
      await expect(hours.last()).toBeInViewport({ ratio: 1 })
    })
  })
}
