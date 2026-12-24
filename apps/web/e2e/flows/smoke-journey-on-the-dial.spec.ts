import { test, expect } from './support'
import { createSmokeHabit, expectSmokeHabitListed, logSmokeHabit } from '../support/smoke-adapters'

test('the production smoke journey creates a habit and logs it on the Today dial', async ({ page }) => {
  const title = `Smoke journey ${Date.now()}`
  await page.goto('/')
  await createSmokeHabit(page, title, 'habit')
  await expect(async () => {
    await page.goto('/')
    await expectSmokeHabitListed(page, title)
  }).toPass({ timeout: 60_000 })
  await logSmokeHabit(page, title)
})
