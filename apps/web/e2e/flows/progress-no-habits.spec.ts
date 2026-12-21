import { expect, test } from './support'

test('a person with no habits sees the empty Progress at once, after one request', async ({ page }) => {
  const requests: number[] = []
  page.on('response', (response) => {
    if (response.url().includes('/api/habits/retrospective')) requests.push(response.status())
  })
  await page.goto('/progress')

  await expect(page.getByText('There is nothing to measure yet.').first()).toBeVisible({ timeout: 2500 })
  expect(requests).toEqual([400])
})
