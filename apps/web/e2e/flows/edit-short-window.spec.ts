import { expect, expectWholeSentenceSeen, test, WORDS } from './support'

const KEYBOARD_OPEN_VIEWPORT = { width: 360, height: 341 }

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`shows the whole sentence of a habit on its 360x341 edit screen (${language})`, async ({ page }) => {
      const words = WORDS[language]
      const title = language === 'en' ? 'Read ten pages' : 'Ler dez páginas'
      const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '21:00' } })
      expect(created.ok()).toBe(true)
      const { id } = (await created.json()) as { id: string }

      await page.setViewportSize(KEYBOARD_OPEN_VIEWPORT)
      await page.goto(`/habits/${id}`)
      const calendarPrompt = page.getByRole('dialog', { name: words.onboarding.wizard.calendarQuestion, exact: true })
      const edit = page.getByRole('button', { name: words.habits.editHabit, exact: true })
      await expect(edit.or(calendarPrompt).first()).toBeVisible()
      if (await calendarPrompt.isVisible()) await calendarPrompt.getByRole('button', { name: words.common.later, exact: true }).click()
      await edit.click()

      const save = page.getByRole('button', { name: words.common.save, exact: true })
      await expect(save).toBeVisible()
      await expect(page.getByRole('button', { name: words.habits.flow.more, exact: true })).toBeVisible()
      const sentence = page.locator('[data-screen="sentence"] [data-scene="sentence"]')
      await expect(sentence).toContainText(title.toLocaleLowerCase(language))
      await expectWholeSentenceSeen(page, page.locator('[data-screen="sentence"] .k-mid'))
      const saveBox = (await save.boundingBox())!
      expect(saveBox.y + saveBox.height, 'Save stays inside the window').toBeLessThanOrEqual(KEYBOARD_OPEN_VIEWPORT.height)
    })
  })
}
