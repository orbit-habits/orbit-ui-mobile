import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.use({ person: 'pro', viewport: { width: 360, height: 640 } })

test('the Get started card does not move the habit row after Today shows it', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const created = await page.request.post('/api/habits', {
    data: { title: 'Read ten pages', frequencyUnit: 'Day', frequencyQuantity: 1 },
  })
  expect(created.ok()).toBe(true)

  await page.addInitScript(() => {
    const tops: number[] = []
    ;(window as unknown as { rowTops: number[] }).rowTops = tops
    const record = () => {
      const row = document.querySelector('[data-habit-check]')
      if (row) tops.push(Math.round(row.getBoundingClientRect().top * 100) / 100)
      requestAnimationFrame(record)
    }
    requestAnimationFrame(record)
  })
  await page.goto('/')

  const row = page.getByRole('button', { name: 'Not done, Log Habit: Read ten pages' })
  await expect(row).toBeVisible()
  const card = page.getByRole('heading', { name: en.today.setupChecklist.title })
  await expect(card).toBeVisible()
  await expect(page.locator('[data-summary-skeleton]')).toHaveCount(0, { timeout: 60_000 })
  await expect(page.locator('.today-astra-sentence').first()).toHaveText(/\S/)
  await page.waitForTimeout(500)

  const tops = await page.evaluate(() => (window as unknown as { rowTops: number[] }).rowTops)
  expect(new Set(tops.slice(tops.findIndex((top) => top > 0))).size, `row tops over time: ${[...new Set(tops)].join(", ")}`).toBe(1)
  const rowBox = (await row.boundingBox())!
  const cardBox = (await card.boundingBox())!
  expect(rowBox.y + rowBox.height, 'the row is inside the first screen').toBeLessThanOrEqual(640)
  expect(cardBox.y, 'the card follows the list').toBeGreaterThan(rowBox.y)
})
