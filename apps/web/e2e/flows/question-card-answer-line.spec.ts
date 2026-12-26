import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

test('an answered question card names only the answer, under the question, and the person says only the answer, also after a reload', async ({ page }) => {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/?astra=open')
  const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill('Ask me a choice')
  await composer.press('Enter')

  await page.getByRole('radio', { name: 'Routine', exact: true }).click({ timeout: 90_000 })
  await page.getByRole('button', { name: en.chat.choice.submit, exact: true }).click()

  const card = conversation.locator('[data-answer-block="question"]')
  await expect(card.getByText(en.chat.choice.answered.replace('{options}', 'Routine'), { exact: true })).toBeVisible({ timeout: 90_000 })
  await expect(card.getByText('What do you want to build?', { exact: true })).toBeVisible()
  const said = conversation.locator('[data-bubble-role="user"]').last()
  await expect(said).toHaveText('Routine')
  await expect(conversation.getByRole('paragraph').filter({ hasText: 'Tell me what to change.' })).toBeVisible({ timeout: 90_000 })
  await expect(conversation.getByText(/build\?:/)).toHaveCount(0)

  await page.reload()
  await page.goto('/?astra=open')
  const reopened = page.getByRole('dialog', { name: 'Orbit', exact: true })
  await expect(reopened.getByRole('paragraph').filter({ hasText: 'Tell me what to change.' })).toBeVisible({ timeout: 90_000 })
  await expect(reopened.locator('[data-bubble-role="user"]').last()).toHaveText('Routine')
  await expect(reopened.getByText(/What do you want to build\?\s*Routine/)).toHaveCount(0)
  const answered = reopened.locator('[data-answer-block="question"]')
  await expect(answered.getByText(en.chat.choice.answered.replace('{options}', 'Routine'), { exact: true })).toBeVisible()
  await expect(answered.getByText('What do you want to build?', { exact: true })).toBeVisible()
  await expect(reopened.getByText(en.chat.choice.closed, { exact: true })).toHaveCount(0)
})
