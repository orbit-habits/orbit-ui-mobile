import { expect, test } from './support'

test('Today keeps reading the current item with a request that no deploy makes stale', async ({ page }) => {
  const answers: number[] = []
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/api/ai/proactive/current') answers.push(response.status())
  })
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  expect((await page.request.post('/api/habits', { data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
  await page.clock.install()
  await page.goto('/')
  await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
  await expect.poll(() => answers.length, { message: 'the first read', timeout: 30_000 }).toBeGreaterThan(0)
  const reads = answers.length

  await page.clock.fastForward(61_000)
  await expect.poll(() => answers.length, { message: 'the read of the next minute', timeout: 30_000 }).toBeGreaterThan(reads)

  expect(answers.filter((status) => status !== 200 && status !== 204)).toEqual([])
  await expect(page.locator('[data-toast-message]')).toHaveCount(0)
})
