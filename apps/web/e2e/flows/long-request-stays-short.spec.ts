import en from '@orbit/shared/i18n/en.json'
import { getShellConversationEntry } from '../layout/shell-conversation-entry'
import { expect, test } from './support'

const LONG = 'Check my habits of today, mainly the tasks with no repeat, because I moved a lot of them during the week and I no longer know what is left. Group the ones that I can do at home, tell me which ones take less than ten minutes, and keep the ones that need another person for the end of the list. Then tell me where to start.'

for (const viewport of [{ width: 360, height: 640 }, { width: 1280, height: 800 }]) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport })

    test('a long request takes four lines at most, and a press shows all of it', async ({ page }) => {
      test.setTimeout(180_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await page.goto('/')
      await getShellConversationEntry(page, viewport.width, en).click()
      const conversation = page.getByRole('dialog', { name: 'Orbit' })
      const composer = conversation.locator('[data-composer-input]')
      await composer.fill(LONG)
      await composer.press('Enter')

      const words = conversation.locator('[data-bubble-role="user"] p').filter({ hasText: LONG })
      const lines = () => words.evaluate((node) => Math.round(node.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(node).lineHeight)))
      await conversation.getByRole('button', { name: en.chat.request.showAll, exact: true }).waitFor()
      expect(await lines()).toBe(4)
      await conversation.getByRole('button', { name: en.chat.request.showAll, exact: true }).click()
      expect(await lines()).toBeGreaterThan(4)
      await conversation.getByRole('button', { name: en.chat.request.showLess, exact: true }).click()
      expect(await lines()).toBe(4)
    })
  })
}
