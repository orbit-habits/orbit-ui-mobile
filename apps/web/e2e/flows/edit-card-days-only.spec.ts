import en from '@orbit/shared/i18n/en.json'
import { updateHabitButton } from '../support/smoke-adapters'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

test('the edit card of a daily habit that gets weekdays alone shows no cleared days on the old side', async ({ page }) => {
  const created = await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok()).toBe(true)
  const { id } = await created.json() as { id: string }
  await page.goto('/')
  const calendarPrompt = page.getByRole('dialog', { name: en.onboarding.wizard.calendarQuestion, exact: true })
  await calendarPrompt.getByRole('button', { name: en.common.later, exact: true }).click()
  await expect(calendarPrompt).toBeHidden()

  await getShellConversationEntry(page, 360, en).click()
  const conversation = page.locator('[data-shell-conversation="overlay"]')
  await conversation.locator('[data-composer-input]').fill('Change Walk to Tuesdays and Thursdays')
  await conversation.getByRole('button', { name: en.shell.composer.send, exact: true }).click()

  const card = conversation.getByText(/Tue, Thu/)
  await expect(card).toBeVisible()
  await expect(conversation.getByText(en.chat.preview.summary.clearDays)).toHaveCount(0)
  await expect(card).toHaveText(/^(.* → )?(.* · )?Tue, Thu$/)
  const approve = updateHabitButton(conversation)
  await expect(approve).toBeVisible()
  await approve.click()
  await expect.poll(async () => (await (await page.request.get(`/api/habits/${id}`)).json()).days).toEqual(['Tuesday', 'Thursday'])
})
