import en from '@orbit/shared/i18n/en.json'
import { expect, finishCreate, test } from './support'

test.use({ viewport: { width: 360, height: 640 } })

test.setTimeout(240_000)

test('a new sub-habit opens its own page before the detail refetch finishes', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.goto('/')
  await expect(page.getByRole('radio', { name: 'All', exact: true })).toBeVisible()

  const create = page.getByRole('button', { name: en.nav.createHabit, exact: true })
    .or(page.getByRole('button', { name: en.habits.createManually, exact: true }))
  await create.first().click()
  await page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true }).fill('workout 3 times a week')
  await page.getByRole('button', { name: en.habits.flow.continue, exact: true }).click()
  await finishCreate(page, en, en.habits.createHabit)
  await page.getByRole('button', { name: en.habits.createHabit, exact: true }).click()
  await page.getByRole('button', { name: en.result.seeToday, exact: true }).click()

  await page.getByRole('radio', { name: en.habits.viewAll, exact: true }).click()
  await page.getByText('workout', { exact: true }).first().click()
  await expect(page).toHaveURL(/\/habits\//)

  let hold = false
  await page.route('**/api/habits/*', async (route) => {
    if (hold && route.request().method() === 'GET') await new Promise((resolve) => setTimeout(resolve, 4000))
    await route.continue()
  })

  await page.getByRole('button', { name: en.habits.detail.addSubHabit }).click()
  await page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true }).fill('stretch every day at 7am')
  await page.getByRole('button', { name: en.habits.flow.continue, exact: true }).click()
  await finishCreate(page, en, en.common.create)
  hold = true
  await page.getByRole('button', { name: en.common.create, exact: true }).click()

  const row = page.getByTestId('detail-children').getByTestId('detail-child-row').filter({ hasText: 'stretch' })
  await expect(row).toBeVisible()
  await row.getByText('stretch', { exact: true }).click()

  await expect(page).toHaveURL(/\/habits\/[^/?]+\?.*parent=/)
  expect(page.url()).not.toContain('optimistic-')
  await expect(page.getByRole('heading', { level: 1, name: 'stretch', exact: true })).toBeVisible()
  await expect(page.getByText('Could not load this habit.')).toHaveCount(0)
})
