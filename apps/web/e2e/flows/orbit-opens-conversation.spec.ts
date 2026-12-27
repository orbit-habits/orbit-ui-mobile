import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test.describe('390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('a press on Orbit opens the conversation', async ({ page }) => {
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    await page.goto('/')
    await page.getByRole('button', { name: en.shell.conversationEntry.open }).click()
    await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible()
  })
})

// WHY: the layout check of main failed when it looked once, while Orbit still walked to the dial and its press waited. https://github.com/orbit-habits/orbit-ui-mobile/actions/runs/51572899787
test.describe('360 by 640 with 25 habits', () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test('once Orbit stands on the dial, the centre of Orbit takes the press and opens the conversation', async ({ page }) => {
    test.setTimeout(240_000)
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    for (let index = 0; index < 25; index += 1) {
      expect((await page.request.post('/api/habits', { data: { title: `Walk with the neighborhood group ${index}`, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
    }
    await page.goto('/')
    await expect(page.locator('[data-page-skeleton]')).toHaveCount(0)
    const entry = page.getByRole('button', { name: en.shell.conversationEntry.open, exact: true }).filter({ visible: true }).first()
    await expect(entry).toBeVisible()
    await expect.poll(async () => {
      const box = (await entry.boundingBox())!
      const name = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label') ?? null, { x: box.x + box.width / 2, y: box.y + box.height / 2 })
      return { name, large: box.width >= 44 && box.height >= 44 }
    }, { message: 'Orbit is 44 or more, and its centre takes the press' }).toEqual({ name: en.shell.conversationEntry.open, large: true })
    const box = (await entry.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible()
  })
})
