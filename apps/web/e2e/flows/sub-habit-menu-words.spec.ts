import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'en' })

test('the English habit menu spells sub-habit with a hyphen in Add sub-habit and Open the sub-habits', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const dueDate = new Date().toLocaleDateString('en-CA')
  const created = await page.request.post('/api/habits', {
    data: { title: 'Morning routine', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  expect((await page.request.post(`/api/habits/${id}/sub-habits`, { data: { title: 'Drink water', dueDate } })).ok()).toBe(true)

  await page.goto('/')
  await page.getByRole('radio', { name: 'All', exact: true }).click()
  const list = page.locator('[data-habit-list]').filter({ visible: true })
  await expect(list).toBeVisible()
  const parentRow = list.locator('[data-testid="habit-row"][data-habit-title="Morning routine"]')
  await expect(parentRow).toBeVisible()

  await parentRow.click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()

  await expect(menu.getByRole('menuitem', { name: 'Add sub-habit', exact: true })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Open the sub-habits', exact: true })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Add sub habit', exact: true })).toHaveCount(0)
  await expect(menu.getByRole('menuitem', { name: 'Open the sub habits', exact: true })).toHaveCount(0)

  await menu.getByRole('menuitem', { name: 'Open the sub-habits', exact: true }).click()
  await expect(list.locator('[data-testid="habit-row"][data-habit-title="Drink water"]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add sub-habit', exact: true })).toBeVisible()
})
