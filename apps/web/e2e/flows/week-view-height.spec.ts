import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test, expect } from './support'

test.use({ viewport: { width: 360, height: 640 } })

for (const [language, texts] of [['en', en], ['pt-BR', ptBR]] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the week uses the height of the screen and the day names stay in view (${language})`, async ({ page }) => {
      await page.goto('/calendar')
      await page.getByRole('radio', { name: texts.calendar.view.week, exact: true }).click()
      const grid = page.getByTestId('calendar-time-grid')
      const headers = page.getByTestId('time-grid-col-header')
      await expect(headers.first()).toBeVisible()
      await page.locator('main').evaluate((node) => { node.scrollTop = node.scrollHeight })

      expect((await grid.boundingBox())!.height).toBeGreaterThan(400)

      await page.getByTestId('time-grid-hour-scroller').evaluate((node) => { node.scrollTo(0, node.scrollHeight) })
      const gridBox = (await grid.boundingBox())!
      const header = (await headers.first().boundingBox())!
      expect(Math.abs(header.y - gridBox.y)).toBeLessThanOrEqual(2)
      await expect(headers.first()).toBeInViewport({ ratio: 1 })
    })
  })
}
