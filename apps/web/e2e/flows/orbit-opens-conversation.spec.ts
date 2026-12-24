import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ viewport: { width: 390, height: 844 } })

test('a press on Orbit opens the conversation', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/')
  await page.getByRole('button', { name: en.shell.astraButton.open }).click()
  await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible()
})
