import { expect, test } from './support'

test('a person with no habits sees the empty Progress at once, after one request', async ({ page }) => {
  const requests: number[] = []
  page.on('response', (response) => {
    if (response.url().includes('/api/habits/retrospective')) requests.push(response.status())
  })
  await page.goto('/progress')

  await expect(page.getByText('Log a habit and I will show how it went.').first()).toBeVisible({ timeout: 2500 })
  expect(requests).toEqual([400])
})

test('a person with no habits never sees the placeholders again when the network comes back and Progress asks again', async ({ page }) => {
  const requests: number[] = []
  page.on('response', (response) => {
    if (response.url().includes('/api/habits/retrospective')) requests.push(response.status())
  })
  await page.goto('/progress')
  await expect(page.getByText('Log a habit and I will show how it went.').first()).toBeVisible({ timeout: 2500 })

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
  await expect(page.getByText('Log a habit and I will show how it went.').first()).toBeVisible()
})

test('a person who already has a habit with no log in the last 30 days is invited to log a habit, not to start one', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)

  const requests: number[] = []
  page.on('response', (response) => {
    if (response.url().includes('/api/habits/retrospective')) requests.push(response.status())
  })
  await page.goto('/progress')

  await expect(page.getByText('Nothing is logged in the last 30 days yet.')).toBeVisible({ timeout: 2500 })
  await expect(page.getByText('Log a habit and I will show how it went.')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Start a habit' })).toHaveCount(0)
  expect(requests).toEqual([200])

  await page.getByRole('link', { name: 'Log habit', exact: true }).click()
  await expect(page.getByText('Read ten pages').first()).toBeVisible()
})
