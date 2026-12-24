import { test, expect } from '@playwright/test'
import { listHabitTitles } from './support/api'
import { smokeLabel } from './support/unique'
import { createSmokeHabit, expectSmokeHabitListed, logSmokeHabit } from './support/smoke-adapters'

test('log a habit from the Today list', async ({ page }) => {
  const title = smokeLabel('log')

  await page.goto('/')

  await createSmokeHabit(page, title)
  await expect
    .poll(() => listHabitTitles(page.request), { timeout: 30_000, intervals: [1_000] })
    .toContain(title)

  await expect(async () => {
    await page.goto('/')
    await expectSmokeHabitListed(page, title)
  }).toPass({ timeout: 60_000 })

  await logSmokeHabit(page, title)
})
