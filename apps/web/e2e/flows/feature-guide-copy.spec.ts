import { expect, test } from './support'

test('the feature guide gives each feature one sentence and names no fixed tool count', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/about')
  await expect(page.getByText('Import calendar?')).toHaveCount(0)
  await page.getByRole('button', { name: 'Orbit guide' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  await dialog.getByRole('tab', { name: 'Orbit', exact: true }).click()
  await expect(dialog.getByText('Built-in tools', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/71/)).toHaveCount(0)

  await dialog.getByRole('tab', { name: 'Connect' }).click()
  await expect(dialog.getByText('Tools', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/93/)).toHaveCount(0)
  await expect(dialog.getByText('Connect an MCP-compatible assistant to Orbit and use it where you already work.')).toBeVisible()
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

  const chart = page.getByTestId('bar-chart')
  const readout = chart.locator('[data-slot="bar-chart-readout"]')
  await chart.getByRole('radio').last().click()
  await expect(readout).toHaveText(/ · \d+ of \d+$/)
  await expect(readout).not.toContainText('%')
})
