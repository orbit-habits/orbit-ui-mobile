import en from '@orbit/shared/i18n/en.json'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

test('the edit card of a habit with no time and no end date shows them only after the arrow', async ({ page }) => {
  const created = await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok()).toBe(true)
  await page.goto('/')
  const calendarPrompt = page.getByRole('dialog', { name: en.onboarding.wizard.calendarQuestion, exact: true })
  await calendarPrompt.getByRole('button', { name: en.common.later, exact: true }).click()
  await expect(calendarPrompt).toBeHidden()

  await getShellConversationEntry(page, 360, en).click()
  const conversation = page.locator('[data-shell-conversation="overlay"]')
  await conversation.locator('[data-composer-input]').fill('Change Walk to Tuesdays and Thursdays at 09:00 until 2027-01-31')
  await conversation.getByRole('button', { name: en.shell.composer.send, exact: true }).click()

  const change = conversation.locator('[data-preview-item-meta]')
  await expect(change.locator('s')).toHaveText(en.habits.frequency.everyDay)
  await expect(change.locator('strong')).toHaveText('Tue, Thu · at 09:00 · Until Jan 31, 2027')
})
