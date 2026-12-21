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

test('a person with no habits never sees the placeholders again when the network comes back and Progress asks again', async ({ page }) => {
  const requests: number[] = []
  page.on('response', (response) => {
    if (response.url().includes('/api/habits/retrospective')) requests.push(response.status())
  })
  await page.goto('/progress')
  await expect(page.getByText('There is nothing to measure yet.').first()).toBeVisible({ timeout: 2500 })

  await page.evaluate(() => {
    const seen = { placeholders: 0 }
    ;(window as unknown as { __seen: typeof seen }).__seen = seen
    const look = () => { if (document.querySelector('[role="progressbar"]')) seen.placeholders += 1 }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true })
  })

  await page.context().setOffline(true)
  await page.context().setOffline(false)
  await expect.poll(() => requests.length).toBe(2)
  await page.waitForTimeout(300)

  expect(await page.evaluate(() => (window as unknown as { __seen: { placeholders: number } }).__seen.placeholders)).toBe(0)
  await expect(page.getByText('There is nothing to measure yet.').first()).toBeVisible()
})
