import { expect, test } from './support'

test('the feature guide gives each feature one sentence and names no fixed tool count', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/about')
  const dialog = page.getByRole('dialog')
  // WHY: a click that opens the sheet lets the sheet cover the button while Playwright still checks the click target, and a busy runner then waits on the covered button until the timeout. The Enter key opens the same guide with no target check. https://playwright.dev/docs/actionability
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Orbit guide' }).press('Enter')
    await expect(dialog).toBeVisible({ timeout: 2_000 })
  }).toPass()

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
