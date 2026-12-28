import { expect, test } from './support'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test('Log on a selection that holds a skipped parent ends the selection and leaves no hidden habit selected', async ({ page, today }) => {
      test.setTimeout(200_000)
      const { words } = today
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      for (const data of [
        { title: 'Alpha', frequencyUnit: 'Day', frequencyQuantity: 1 },
        { title: 'Bravo', frequencyUnit: 'Day', frequencyQuantity: 1 },
        { title: 'Charlie', frequencyUnit: 'Day', frequencyQuantity: 1, subHabits: ['Delta', 'Echo'] },
      ]) {
        const created = await page.request.post('/api/habits', { data })
        expect(created.ok(), await created.text()).toBe(true)
      }

      await page.goto('/')
      await today.bringToFront('Charlie')
      await page.getByRole('button', { name: words.habits.actions.skip, exact: true }).click()
      await page.getByRole('button', { name: words.habits.skipQuestion.all }).click()
      await expect(page.getByRole('status').filter({ hasText: words.today.dial.inFront.replace('{name}', 'Alpha') })).toBeAttached()

      await today.selectAll()
      const logSelected = page.getByRole('button', { name: words.habits.bulkBar.log, exact: true })
      await expect(page.getByRole('button', { name: words.common.deselectAll, exact: true })).toBeVisible()
      await logSelected.click()
      await today.closeCelebrations()

      await expect(logSelected).toHaveCount(0)
      await expect(page.getByRole('button', { name: words.common.selectAll, exact: true })).toHaveCount(0)
      await expect(today.doneMoment()).toBeVisible()
    })
  })
}
