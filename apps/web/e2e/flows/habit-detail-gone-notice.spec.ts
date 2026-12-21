import type { Page } from '@playwright/test'
import { expect, test } from './support'

async function comeBackToTab(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

test('a habit deleted elsewhere while its detail is open shows the unavailable screen, no toast that outlives it', async ({ page }) => {
  test.setTimeout(120_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: false } })).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  await page.goto(`/habits/${id}`)
  await expect(page.getByRole('heading', { name: 'Read ten pages' })).toBeVisible()

  const goneNotice = page.getByText(/That habit is not here any more/)
  expect((await page.request.delete(`/api/habits/${id}`)).ok()).toBe(true)
  await comeBackToTab(page)

  await expect(page.getByText('I could not load this habit.')).toBeVisible()
  const noticeShown = await goneNotice.first().waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)
  expect(noticeShown, 'the detail screen toasts its own missing habit').toBe(false)

  await page.getByRole('textbox', { name: 'What would you like to do?' }).fill('Plan my week')
  const conversation = page.getByRole('dialog', { name: 'Orbit' })
  await expect(conversation).toBeVisible()
  await expect(goneNotice).toHaveCount(0)
})
