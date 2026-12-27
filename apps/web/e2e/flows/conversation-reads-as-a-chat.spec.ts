import en from '@orbit/shared/i18n/en.json'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

for (const viewport of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport })

    test('the message of the person stands in a bubble at the right, and the answer stands at the left', async ({ page }) => {
      test.setTimeout(180_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await getShellConversationEntry(page, viewport.width, en).click()
      const conversation = page.getByRole('dialog', { name: 'Orbit' })
      const composer = conversation.locator('[data-composer-input]')
      await composer.fill('Hi there')
      await composer.press('Enter')

      const answer = conversation.locator('[data-bubble-role="ai"]').last()
      await expect(answer).toHaveText(/\S/, { timeout: 90_000 })
      const bubble = conversation.locator('[data-bubble-role="user"] > div').filter({ hasText: 'Hi there' })
      const thread = await conversation.getByRole('article').last().boundingBox()
      const [mine, its] = [await bubble.boundingBox(), await answer.boundingBox()]
      expect(mine!.x + mine!.width, 'the bubble ends at the right edge of the thread').toBeCloseTo(thread!.x + thread!.width, 0)
      expect(mine!.width, 'the bubble is as wide as its words').toBeLessThan(thread!.width / 2)
      expect(its!.x, 'the answer starts at the left edge of the thread').toBeCloseTo(thread!.x, 0)
      const paper = (locator: typeof bubble) => locator.evaluate((node) => getComputedStyle(node).backgroundColor)
      expect(await paper(bubble)).not.toBe(await paper(answer))
    })
  })
}
