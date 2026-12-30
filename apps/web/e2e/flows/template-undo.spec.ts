import { expect, test, WORDS } from './support'

const name = 'Before the hike'
const items = ['Fill bottle', 'Pack snacks', 'Find keys', 'Check weather']

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test('Undo restores a deleted template and keeps its four steps in order', async ({ page }) => {
      test.setTimeout(240_000)
      const words = WORDS[language]
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const radio = (name: string) => page.getByRole('radio', { name: new RegExp(`^${name}`) })
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.post('/api/checklist-templates', { data: { name, items } })).ok()).toBe(true)

      await page.goto('/habits/new', { waitUntil: 'domcontentloaded' })
      await page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true }).fill('Pack for the hike')
      await button(words.habits.flow.continue).click()
      await radio(words.habits.flow.when.everyDay).click()
      await radio(words.habits.flow.time.none).click()
      await button(words.habits.flow.more).click()
      await page.getByRole('button', { name: new RegExp(`^${words.habits.form.checklist}`) }).click()
      await radio(words.habits.flow.checklist.useTemplate).click()

      const trash = button(`${words.common.delete}: ${name}`)
      const toast = page.locator('[data-flow-notice]').getByRole('group', { name: language === 'en' ? 'Template deleted' : 'Modelo apagado', exact: true })
      for (const shortcut of [undefined, language === 'en' ? 'Control+z' : 'Meta+z']) {
        await trash.click()
        await expect(trash).toBeHidden()
        await expect(toast).toBeVisible()
        if (shortcut) await page.keyboard.press(shortcut)
        else await toast.getByRole('button', { name: words.undo.action, exact: true }).click()
        await expect(trash).toBeVisible()
        await expect.poll(async () => {
          const response = await page.request.get('/api/checklist-templates')
          expect(response.ok()).toBe(true)
          const templates = await response.json() as { name: string; items: string[] }[]
          return templates.filter((template) => template.name === name).map((template) => template.items)
        }).toEqual([items])
      }

      await radio(name).click()
      for (const [index, item] of items.entries()) {
        const field = page.getByRole('textbox', {
          name: words.habits.form.checklistItemLabel.replace('{n}', String(index + 1)),
          exact: true,
        })
        await field.scrollIntoViewIfNeeded()
        await expect(field).toHaveValue(item)
      }
    })
  })
}
