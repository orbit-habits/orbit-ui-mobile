import type { Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test, expect } from './support'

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

    test(`the week keeps one scroll owner above the tab bar and pins day names when height allows (${language})`, async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 915 })
      await page.goto('/calendar')
      await page.getByRole('radio', { name: texts.calendar.view.week, exact: true }).click()

      const grid = page.getByTestId('calendar-time-grid')
      const scroller = page.getByTestId('time-grid-hour-scroller')
      const pane = scroller.getByTestId('time-grid-day-pane')
      const headers = page.getByTestId('time-grid-col-header')
      const hours = page.getByTestId('time-grid-hour-label')
      const tabBar = page.locator('[data-shell-tab-bar]')
      const calendarHeader = page.getByTestId('calendar-header-group')

      await expect(headers.first()).toBeVisible()
      await expect.poll(() => scrollOwners(hours.first())).toEqual(['time-grid-hour-scroller'])

      const tallGridBox = (await grid.boundingBox())!
      const tallTabBox = (await tabBar.boundingBox())!
      expect(tallGridBox.height).toBeGreaterThan(400)
      expect(tallGridBox.y + tallGridBox.height).toBeLessThanOrEqual(tallTabBox.y)
      await expect(pane).toHaveAttribute('data-pinning', 'pinned')

      await scroller.evaluate((node) => { node.scrollTop = node.scrollHeight })
      const pinnedHeaderBox = (await headers.first().boundingBox())!
      expect(Math.abs(pinnedHeaderBox.y - tallGridBox.y)).toBeLessThanOrEqual(2)
      await expect(headers.first()).toBeInViewport({ ratio: 1 })
      await expect(hours.last()).toBeInViewport({ ratio: 1 })
      await expect(calendarHeader).toBeInViewport({ ratio: 1 })

      for (const width of [412, 360]) {
        await page.setViewportSize({ width, height: 640 })
        await expect.poll(() => scrollOwners(hours.first())).toEqual(['time-grid-hour-scroller'])
        const shortGridBox = (await grid.boundingBox())!
        const shortTabBox = (await tabBar.boundingBox())!
        expect(shortGridBox.y + shortGridBox.height).toBeLessThanOrEqual(shortTabBox.y)
        await expect(pane).toHaveAttribute('data-pinning', 'scrolling')

        await scroller.evaluate((node) => { node.scrollTop = node.scrollHeight })
        await expect(hours.last()).toBeInViewport({ ratio: 1 })
        await expect(calendarHeader).toBeInViewport({ ratio: 1 })
      }
    })
  })
}
