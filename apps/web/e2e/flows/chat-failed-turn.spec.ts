import en from '@orbit/shared/i18n/en.json'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

test('a person retries a failed chat turn while a deleted habit is still cached', async ({ page }) => {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  const loaded = ['', '/metrics', '/logs'].map((path) => page.waitForResponse((response) => response.url().endsWith(`/api/habits/${id}${path}`) && response.ok()))
  await page.goto(`/habits/${id}`)
  await expect(page.getByRole('heading', { name: 'Read ten pages' })).toBeVisible()
  await Promise.all(loaded)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page).not.toHaveURL(new RegExp(`/habits/${id}`))

  const deletedOnAnotherDevice = await page.request.delete(`/api/habits/${id}`)
  expect(deletedOnAnotherDevice.ok()).toBe(true)
  const goneNotice = page.getByText(/That habit is not here any more/)

  let streams = 0
  page.on('request', (request) => { if (request.url().endsWith('/api/chat/stream')) streams += 1 })
  await getShellConversationEntry(page, 360, en).click()
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill('Fail this turn')
  await composer.press('Enter')

  await expect(conversation.getByText('Failed to send message. Please try again.')).toBeVisible({ timeout: 90_000 })
  expect(streams).toBe(1)
  const noticeShown = await goneNotice.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false)
  expect(noticeShown).toBe(false)

  await conversation.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect.poll(() => streams, { timeout: 10_000 }).toBe(2)
})
