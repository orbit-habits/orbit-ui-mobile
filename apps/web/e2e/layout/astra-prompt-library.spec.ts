import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { test } from './upgrade-fixtures'

for (const width of [412, 1352]) {
  test.describe(`Astra ideas at ${width}`, () => {
    test.use({ appLocale: 'en', viewport: { width, height: 915 }, layoutProfile: { hasProAccess: true, hasGoogleConnection: true, aiMessagesUsed: 0 } })

    test('opens the ideas, picks a category and returns to the draft', async ({ page }) => {
      await page.goto('/?astra=open')
      const conversation = page.locator('[data-shell-conversation="overlay"]')
      const input = conversation.locator('[data-composer-input]')
      await input.fill('My draft')
      const options = conversation.getByRole('button', { name: en.common.options, exact: true })
      await options.click()
      await page.getByRole('menuitem', { name: en.chat.templates.browse, exact: true }).click()
      const library = page.locator('[data-prompt-library]')
      await expect(library).toBeVisible()
      const category = library.getByRole('button', { name: en.chat.templates.categories.calendar, exact: true })
      await category.click()
      await expect(category).toHaveAttribute('aria-pressed', 'true')
      await expect(library.getByRole('region', { name: en.chat.templates.categories.calendar, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(library).toHaveCount(0)
      await expect(input).toHaveValue('My draft')
      await expect(options).toBeFocused()
    })
  })
}
