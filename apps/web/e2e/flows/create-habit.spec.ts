import { createSmokeHabit } from '../support/smoke-adapters'
import { expect, test } from './support'

test('a person creates a daily habit and sees it on Today after a reload', async ({ page }) => {
  await page.goto('/')
  await createSmokeHabit(page, 'Read ten pages')
  await page.goto('/')
  await expect(page.getByText('Read ten pages').first()).toBeVisible()
})
