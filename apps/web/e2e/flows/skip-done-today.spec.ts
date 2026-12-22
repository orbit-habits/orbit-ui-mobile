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
  const notDone = page.getByRole('button', { name: 'Not done, Log Habit: Stretch' })
  const done = page.getByRole('button', { name: 'Done, Mark incomplete: Stretch' })
  // WHY: a tap before the page hydrates does nothing, so the tap repeats until the habit shows done. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    if (await notDone.isVisible()) await notDone.click()
    await expect(done).toBeVisible({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })

  await page.getByRole('radio', { name: 'All', exact: true }).click()
  await expect(page.getByText('Tomorrow', { exact: true })).toBeVisible()

  await page.getByTestId('habit-row').and(page.locator('[data-habit-title="Stretch"]')).getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByTestId('habit-row').and(page.locator('[data-habit-title="Walk"]')).getByRole('button', { name: 'More actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Skip' })).toBeVisible()
})
