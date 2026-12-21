import { expect, test } from './support'

test('a habit done today has no Skip in its menu, and a habit due today still has it', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (const title of ['Stretch', 'Walk']) {
    const created = await page.request.post('/api/habits', {
      data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 },
    })
    expect(created.ok()).toBe(true)
  }
  await page.goto('/')
  await page.getByRole('button', { name: 'Not done, Log Habit: Stretch' }).click()
  await expect(page.getByRole('button', { name: 'Done, Mark incomplete: Stretch' })).toBeVisible()

  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(page.getByText('Tomorrow', { exact: true })).toBeVisible()

  await page.getByTestId('habit-row').and(page.locator('[data-habit-title="Stretch"]')).getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByTestId('habit-row').and(page.locator('[data-habit-title="Walk"]')).getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toBeVisible()
})
