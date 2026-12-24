import { expect, test } from './support'

test('deleting an open goal leaves one message and an Undo that nothing covers, and Undo brings the goal back', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/goals', {
    data: { title: 'Run a 10k', targetValue: 10, unit: 'km' },
  })
  expect(created.ok()).toBe(true)

  await page.goto('/progress/goals')
  await page.getByText('Run a 10k').first().click()
  await expect(page.getByRole('heading', { name: /Run a 10k/ })).toBeVisible()

  await page.getByRole('button', { name: 'More actions' }).first().click()
  await page.getByRole('menuitem', { name: 'Delete goal' }).or(page.getByText('Delete goal')).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete goal' }).click()

  await expect(page.getByText('Goal deleted', { exact: true }).last()).toBeVisible()
  await expect(page).toHaveURL(/\/progress\/goals$/)
  const undo = page.getByRole('button', { name: 'Undo' })
  await expect(undo).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(page.getByText('That goal is not here any more.')).toHaveCount(0)
  const box = await undo.boundingBox()
  expect(box).not.toBeNull()
  const covered = await page.evaluate(({ x, y }) => {
    const top = document.elementFromPoint(x, y)
    return top?.closest('button')?.textContent !== 'Undo'
  }, { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 })
  expect(covered, 'something covers the Undo button').toBe(false)
  await page.screenshot({ path: 'test-results/goal-delete-undo.png' })

  await undo.click()
  await page.goto('/progress/goals')
  await expect(page.getByText('Run a 10k').first()).toBeVisible()
})
