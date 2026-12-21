import type { Locator, Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

async function askForCard(page: Page, ask: 'Ask me a choice' | 'Ask me a form') {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
  await page.goto('/?astra=open')
  const conversation = page.locator('[data-shell-conversation="overlay"]')
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill(ask)
  await composer.press('Enter')
  const card = conversation.locator('[data-answer-block]').last()
  await card.getByRole('button', { name: 'Routine', exact: true }).click({ timeout: 90_000 })
  if (ask === 'Ask me a form') {
    await card.getByRole('button', { name: 'Yes', exact: true }).click()
  }
  return {
    composer,
    send: card.getByRole('button', { name: en.chat.choice.submit, exact: true }),
    closedLine: card.locator('p[tabindex="-1"]'),
  }
}

async function pressSendKeepingFocus(send: Locator) {
  await send.dispatchEvent('click')
}

for (const ask of ['Ask me a choice', 'Ask me a form'] as const) {
  test.describe(`after the Send of the ${ask} card`, () => {
    test('the composer keeps the focus and the typing when the person is in it as the reply ends', async ({ page }) => {
      const { composer, send, closedLine } = await askForCard(page, ask)
      await composer.click()
      await pressSendKeepingFocus(send)
      await page.keyboard.type('Plan tomorrow')
      await expect(closedLine).toBeVisible({ timeout: 90_000 })
      await page.keyboard.type(' too')
      await expect(composer).toBeFocused()
      await expect(composer).toHaveValue('Plan tomorrow too')
    })

    test('the closed line takes the focus when the person did not move', async ({ page }) => {
      const { send, closedLine } = await askForCard(page, ask)
      await send.click()
      await expect(closedLine).toBeFocused({ timeout: 90_000 })
    })
  })
}
