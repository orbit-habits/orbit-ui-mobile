import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

test('an answered question card says what the person chose when a fresh page with no chat state opens the conversation', async ({ page, browser }) => {
  test.setTimeout(180_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/?astra=open')
  const conversation = page.getByRole('dialog', { name: 'Orbit', exact: true })
  const composer = conversation.locator('[data-composer-input]')
  await composer.fill('Ask me a choice')
  await composer.press('Enter')
  await page.getByRole('radio', { name: 'Routine', exact: true }).click({ timeout: 90_000 })
  await page.getByRole('button', { name: en.chat.choice.submit, exact: true }).click()
  await expect(conversation.getByRole('paragraph').filter({ hasText: 'Tell me what to change.' })).toBeVisible({ timeout: 90_000 })

  const fresh = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 360, height: 640 } })
  await fresh.addCookies(await page.context().cookies())
  const freshPage = await fresh.newPage()
  await freshPage.goto('/?astra=open')
  const reopened = freshPage.getByRole('dialog', { name: 'Orbit', exact: true })
  await expect(reopened.getByRole('paragraph').filter({ hasText: 'Tell me what to change.' })).toBeVisible({ timeout: 90_000 })
  const card = reopened.locator('[data-answer-block="question"]')
  await expect(card.getByText('What do you want to build?', { exact: true })).toBeVisible()
  await expect(card.getByText(en.chat.choice.answered.replace('{options}', 'Routine'), { exact: true })).toBeVisible()
  await expect(reopened.getByText(en.chat.choice.closed, { exact: true })).toHaveCount(0)
  await freshPage.screenshot({ path: test.info().outputPath('fresh-page.png'), fullPage: true })
  await fresh.close()
})
