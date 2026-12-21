import { expect, test } from './support'

test('a person retries a failed chat turn while a deleted habit is still cached', async ({ page }) => {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  await page.goto(`/habits/${id}`)
  await expect(page.getByRole('heading', { name: 'Read ten pages' })).toBeVisible()

  const deletedOnAnotherDevice = await page.request.delete(`/api/habits/${id}`)
  expect(deletedOnAnotherDevice.ok()).toBe(true)

  let streams = 0
  page.on('request', (request) => { if (request.url().endsWith('/api/chat/stream')) streams += 1 })
  await page.locator('[data-composer-input]').first().click()
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill('Plan my week')
  await composer.press('Enter')

  await expect(conversation.getByText('Failed to send message. Please try again.')).toBeVisible({ timeout: 90_000 })
  expect(streams).toBe(1)

  await conversation.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect.poll(() => streams, { timeout: 10_000 }).toBe(2)
})
