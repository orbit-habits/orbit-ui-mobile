import en from '@orbit/shared/i18n/en.json'
import { getShellConversationEntry, waitForSettledAstraStack } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

test('a plain chat message gets a text answer and no error', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/')
  await waitForSettledAstraStack(page)
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  await expect(async () => {
    await getShellConversationEntry(page, 360, en).click()
    await expect(conversation).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  const composer = conversation.locator('[data-composer-input]')
  const stream = page.waitForResponse((response) => response.url().endsWith('/api/chat/stream'))
  await composer.fill('Hello')
  await composer.press('Enter')

  expect((await stream).status()).toBe(200)
  await expect(conversation.getByText('Tell me what to change.').first()).toBeVisible({ timeout: 30_000 })
  await expect(conversation.getByText('Failed to send message. Please try again.')).toHaveCount(0)
})
