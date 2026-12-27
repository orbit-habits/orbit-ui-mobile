import { expect, test, WORDS } from './support'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`creation drafts and step actions (${language})`, () => {
    test.use({ language })

    test('new habit and new goal keep their drafts across reload and complete with fewer presses', async ({ page }) => {
      test.setTimeout(180_000)
      const words = WORDS[language]
      await page.setViewportSize({ width: 390, height: 844 })
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)

      let beforeUnloadDialogs = 0
      page.on('dialog', async (dialog) => {
        if (dialog.type() === 'beforeunload') beforeUnloadDialogs += 1
        await dialog.accept()
      })

      await page.goto('/habits/new')
      const titleInput = page.getByRole('textbox', { name: words.habits.flow.what.label, exact: true })
      await titleInput.fill('Morning routine')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.when.everyDay}`) }).click()
      await page.getByRole('radio', { name: new RegExp(`^${words.habits.flow.time.none}`) }).click()

      await page.getByRole('button', { name: words.habits.flow.more, exact: true }).click()

      await page.getByRole('button', { name: new RegExp(`^${words.habits.detail.inside}`) }).click()
      await page.getByRole('button', { name: words.habits.form.addSubHabit, exact: true }).click()
      const firstSubHabit = page.locator('input[name="subHabit-0"]')
      await expect(firstSubHabit).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.locator('input[name^="subHabit-"]')).toHaveCount(1)
      await page.keyboard.type('Drink water')
      await page.keyboard.press('Enter')
      await expect(page.locator('input[name="subHabit-1"]')).toBeFocused()
      await page.keyboard.type('Stretch')
      await page.keyboard.press('Enter')
      await expect(page.locator('input[name="subHabit-2"]')).toBeFocused()
      await page.keyboard.type('Read')
      await page.keyboard.press('Enter')
      await expect(page.locator('input[name="subHabit-3"]')).toBeFocused()
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()

      await page.getByRole('button', { name: new RegExp(`^${words.habits.form.checklist}`) }).click()
      await page.getByPlaceholder(words.habits.form.checklistPlaceholder).fill('Open curtains')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(page.getByText(words.common.discardChangesTitle)).toHaveCount(0)

      await page.getByRole('button', { name: new RegExp(`^${words.habits.form.tags}`) }).click()
      const newTag = page.getByRole('textbox', { name: words.habits.form.newTag, exact: true })
      await newTag.fill('Health')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(newTag).toHaveCount(0)
      await expect(page.getByText(words.common.discardChangesTitle)).toHaveCount(0)

      await page.reload()
      expect(beforeUnloadDialogs).toBe(0)
      await expect(titleInput).toHaveValue('Morning routine')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()

      const createHabitButton = page.getByRole('button', { name: words.habits.createHabit, exact: true })
      await expect(createHabitButton).toBeVisible()
      await createHabitButton.click()
      await expect(page.getByText(words.habits.form.subHabitTitleRequired)).toHaveCount(0)
      await expect(page.getByRole('button', { name: words.result.createAnother, exact: true })).toBeVisible()

      const habitsResponse = await page.request.get('/api/habits?pageSize=50')
      expect(habitsResponse.ok()).toBe(true)
      const habitsJson = (await habitsResponse.json()) as {
        items: Array<{ title: string; children?: Array<{ title: string }>; checklistItems?: Array<{ text: string }>; tags?: Array<{ name: string }> }>
      }
      const parent = habitsJson.items.find((item) => item.title === 'Morning routine')
      expect(parent).toBeDefined()
      expect(parent?.checklistItems?.map((item) => item.text)).toEqual(['Open curtains'])
      expect(parent?.tags?.map((tag) => tag.name)).toEqual(['Health'])
      expect(parent?.children?.map((item) => item.title)).toEqual(['Drink water', 'Stretch', 'Read'])

      await page.goto('/habits/new')
      await expect(titleInput).toHaveValue('')

      await page.goto('/progress/goals')
      await page.getByRole('button', { name: words.progressScreen.goals.createAction, exact: true }).click()
      const goalTitle = page.getByRole('textbox', { name: words.goals.form.title, exact: true })
      await goalTitle.fill('Read books')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()

      const amountInput = page.getByRole('textbox', { name: words.goals.form.targetValueQuestion, exact: true })
      await amountInput.fill('12')
      await amountInput.press('Enter')
      await expect(page.getByText(words.goals.form.unitRequired, { exact: true })).toBeVisible()
      const unitInput = page.getByRole('textbox', { name: words.goals.form.unitQuestion, exact: true })
      await expect(unitInput).toBeFocused()
      await unitInput.fill('books')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await page.getByRole('radio', { name: words.goals.flow.deadline.yearEnd, exact: true }).click()

      await page.reload()
      expect(beforeUnloadDialogs).toBe(0)
      await page.getByRole('button', { name: words.progressScreen.goals.createAction, exact: true }).click()
      await expect(goalTitle).toHaveValue('Read books')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(amountInput).toHaveValue('12')
      await expect(unitInput).toHaveValue('books')
      await page.getByRole('button', { name: words.habits.flow.continue, exact: true }).click()
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(1)
      await expect(page.getByRole('radio', { name: words.goals.flow.deadline.none, exact: true })).not.toBeChecked()

      await page.getByRole('button', { name: words.habits.flow.close, exact: true }).click()
      await expect(page.getByText(words.common.discardChangesTitle)).toBeVisible()
      await page.getByRole('button', { name: words.common.discardChangesAction, exact: true }).click()
      await page.getByRole('button', { name: words.progressScreen.goals.createAction, exact: true }).click()
      await expect(goalTitle).toHaveValue('')
    })
  })
}
