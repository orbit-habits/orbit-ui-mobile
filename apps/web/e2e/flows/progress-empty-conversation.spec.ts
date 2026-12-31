import { expect, test, WORDS } from './support'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ person: 'pro', language, viewport: { width: 360, height: 640 } })
    test('opens the conversation from empty Progress', async ({ page }) => {
      test.setTimeout(180_000)
      const words = WORDS[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/progress')
      await expect(page.getByText(words.progressScreen.window.empty, { exact: true })).toBeVisible({ timeout: 90_000 })
      await page.getByRole('button', { name: words.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first().click()
      await expect(page.getByRole('dialog', { name: 'Orbit', exact: true })).toBeVisible()
    })
  })
}
