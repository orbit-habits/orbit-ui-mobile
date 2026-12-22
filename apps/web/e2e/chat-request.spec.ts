import { expect, test } from '@playwright/test'
import { askOrbit, updateHabitButton } from './support/smoke-adapters'

test('one short request to Orbit gives one complete preview, and Approve saves it', async ({ page }) => {
  test.setTimeout(180_000)
  const title = 'Morning walk'
  const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })
  expect(created.ok()).toBe(true)
  const { id } = (await created.json()) as { id: string }
  await page.goto('/')

  const conversation = await askOrbit(page, `Change ${title} to Tuesdays and Thursdays`)

  const approve = updateHabitButton(conversation)
  await expect(approve).toBeVisible({ timeout: 90_000 })
  await expect(conversation.getByText(/(Tue, Thu|ter\.?, qui\.?)$/i)).toBeVisible()
  expect(await conversation.locator('[data-answer-block]').count()).toBeLessThanOrEqual(1)

  await approve.click()
  await expect
    .poll(async () => ((await (await page.request.get(`/api/habits/${id}`)).json()) as { days?: string[] }).days, { timeout: 30_000, intervals: [1_000] })
    .toEqual(['Tuesday', 'Thursday'])
})
