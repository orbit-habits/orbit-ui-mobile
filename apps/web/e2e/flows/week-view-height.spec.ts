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
      const strings = page.getByTestId('calendar-strings')
      const days = strings.getByRole('button')
      await expect(days).toHaveCount(7)
      await page.locator('main').evaluate((node) => { node.scrollTop = node.scrollHeight })

      expect((await strings.boundingBox())!.height).toBeGreaterThan(300)
      const tabBar = (await page.locator('[data-shell-tab-bar]').boundingBox())!
      for (const day of await days.all()) {
        await expect(day).toBeInViewport({ ratio: 1 })
        const box = (await day.boundingBox())!
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.y + box.height).toBeLessThanOrEqual(tabBar.y)
      }
    })
  })
}
