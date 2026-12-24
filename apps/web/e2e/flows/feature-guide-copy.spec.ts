import { expect, test } from './support'

test('the feature guide gives each feature one sentence and names no fixed tool count', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/about')
  await expect(page.getByText('Import calendar?')).toHaveCount(0)
  await page.getByRole('button', { name: 'Orbit guide' }).click()
  const guide = page.locator('main, body').first()

  await page.getByRole('button', { name: 'Orbit', exact: true }).click()
  await expect(guide.getByText('Built-in tools', { exact: true })).toBeVisible()
  await expect(guide.getByText(/71/)).toHaveCount(0)

  await page.getByRole('button', { name: 'Back' }).first().click()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(guide.getByText('Tools', { exact: true })).toBeVisible()
  await expect(guide.getByText(/93/)).toHaveCount(0)
  await expect(guide.getByText('Connect an MCP-compatible assistant to Orbit and use it where you already work.')).toBeVisible()
})

test('the day label of the Progress bar chart shows the done and scheduled count with no percentage', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  expect((await page.request.post(`/api/habits/${id}/log`, { data: {} })).ok()).toBe(true)
  await page.goto('/progress')

  const readout = page.locator('[data-reading]')
  // WHY: the rays of the sun breathe all the time, so a click that waits for a still element never fires: a keyboard person presses Enter on the ray, and a tap lands at its centre. https://playwright.dev/docs/actionability#stable
  const ray = page.locator('[data-scene="ray"]').last()
  await ray.focus()
  await page.keyboard.press('Enter')
  await expect(readout).toHaveText(/: \d+ of \d+\.$/)
  await expect(readout).not.toContainText('%')

  const box = (await ray.boundingBox())!
  await page.locator('[data-scene="ray"]').first().focus()
  await page.keyboard.press('Enter')
  const first = await readout.textContent()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(readout).not.toHaveText(first ?? '')
  await expect(readout).toHaveText(/: \d+ of \d+\.$/)
  await expect(readout).not.toContainText('%')
})
