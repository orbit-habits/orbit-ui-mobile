import { test, expect } from './support'

test.use({ person: 'pro' })

// WHY: the line under the dial keeps the room of its wait, so the habit on the dial stays where it is while the sentence arrives. https://github.com/thomasluizon/orbit-tickets/issues/3698
test('the summary sentence is visible under the dial and arrives without moving the habit on the dial', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.goto('/')
  const habit = page.getByRole('list', { name: 'The habits of the day' }).getByRole('button', { name: 'Read ten pages', exact: true })
  await expect(habit).toBeVisible()
  const before = (await habit.boundingBox())!
  const sentence = page.locator('.today-quiet-sentence').first()
  await expect(sentence).toBeVisible()
  await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
  await expect(sentence).toHaveText(/\S/)
  const after = (await habit.boundingBox())!
  expect(after.y, 'the habit on the dial did not move when the sentence arrived').toBeCloseTo(before.y, 0)
  expect(after.x).toBeCloseTo(before.x, 0)
})
