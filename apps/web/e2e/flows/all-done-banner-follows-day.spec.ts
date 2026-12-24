import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'pt-BR' })

test('the screen that says the day is done leaves when the habit is marked not done or deleted', async ({ page, today }) => {
  const title = 'Beber 2 litros de água'
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.goto('/')

  await today.log(title).click()
  await expect(today.doneMoment()).toBeVisible()

  await today.seeDay()
  await expect(today.doneMoment()).toHaveCount(0)
  await today.unlog(title).click()
  await expect(today.log(title)).toBeVisible()
  await expect(today.doneMoment()).toHaveCount(0)

  await today.log(title).click()
  await expect(today.doneMoment()).toBeVisible()
  await today.seeDay()

  // WHY: the list reads again after the log and closes a menu that opened before it, so the menu opens again until the item takes the tap. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    await today.openOptions()
    await page.getByRole('menuitem', { name: 'Apagar' }).click({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Apagar hábito', exact: true }).click()
  await expect(page.getByText(title)).toHaveCount(0)
  await expect(today.doneMoment()).toHaveCount(0)
})
