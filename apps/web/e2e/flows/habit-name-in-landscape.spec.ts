import { expect, test, WORDS } from './support'

const words = WORDS['pt-BR']
const title = 'Caminhar no parque'

test.use({ language: 'pt-BR', viewport: { width: 640, height: 360 } })

test('shows the name and log control when a habit opens from Today in landscape', async ({ page }) => {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const habit = await page.request.post('/api/habits', {
    data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(habit.ok()).toBe(true)

  await page.goto('/')
  const openHabit = page.locator('[data-dial-open]').filter({ hasText: title })
  await expect(openHabit).toBeVisible()
  await openHabit.press('Enter')
  await expect(page).toHaveURL(/\/habits\//, { timeout: 60_000 })

  await expect(page.getByRole('heading', { name: title, exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: words.habits.logHabit, exact: true })).toBeInViewport({ ratio: 1 })
})
