import { expect, test } from './support'

const texts = {
  en: { subject: 'A bug', required: 'Write at least one sentence about what happened.' },
  'pt-BR': { subject: 'Um erro', required: 'Escreva pelo menos uma frase sobre o que aconteceu.' },
} as const

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the support message field shows its error only after the person leaves it (${language})`, async ({ page }) => {
      const { subject, required } = texts[language]
      await page.goto('/support')
      await page.getByRole('button', { name: subject }).click()
      const message = page.locator('textarea[name="message"]')
      await expect(message).toBeVisible()
      await expect(message).toBeFocused()
      await page.waitForTimeout(1500)
      await expect(message).toBeFocused()
      await expect(page.getByText(required)).toHaveCount(0)
      await expect(message).not.toHaveAttribute('aria-invalid', 'true')

      await page.getByRole('heading').first().click()
      await expect(page.getByText(required)).toBeVisible()
    })
  })
}
