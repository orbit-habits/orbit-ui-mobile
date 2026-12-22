import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'pt-BR' })

test('the banner that says the day is done leaves when the habit is marked not done or deleted', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title: 'Beber 2 litros de água', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.goto('/')
  const banner = page.getByRole('region', { name: 'Tudo feito: 1 hábito hoje.' })
  const notDone = page.getByRole('button', { name: 'Não feito, Registrar hábito: Beber 2 litros de água' })
  const done = page.getByRole('button', { name: 'Feito, Marcar como não feito: Beber 2 litros de água' })

  await notDone.click()
  await expect(banner).toBeVisible()

  await page.getByRole('radio', { name: 'Todos', exact: true }).click()
  await done.click()
  await expect(notDone).toBeVisible()
  await expect(banner).toHaveCount(0)

  await notDone.click()
  await expect(banner).toBeVisible()

  // WHY: the list reads again after the log and closes a menu that opened before it, so the menu opens again until the item takes the tap. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    await page.getByRole('button', { name: 'Mais ações' }).click()
    await page.getByRole('menuitem', { name: 'Apagar' }).click({ timeout: 3000 })
  }).toPass({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Apagar hábito', exact: true }).click()
  await expect(page.getByText('Beber 2 litros de água')).toHaveCount(0)
  await expect(banner).toHaveCount(0)
})
