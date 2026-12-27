import type { Page } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

const TARGET = 44

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } })

async function pressPoints(page: Page) {
  return page.evaluate(({ talk, create }) => {
    const bar = document.querySelector('.k-plus')!.getBoundingClientRect()
    const y = bar.top + bar.height / 2
    const out: Record<string, number[]> = { talk: [], create: [] }
    for (let x = Math.floor(bar.left - 60); x <= Math.ceil(bar.right + 60); x++) {
      const name = document.elementFromPoint(x, y)?.closest('button')?.getAttribute('aria-label')
      if (name === talk) out.talk!.push(x)
      else if (name === create) out.create!.push(x)
    }
    return out
  }, { talk: en.shell.conversationEntry.open, create: en.nav.createHabit })
}

for (const viewport of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport })

    test('a press on Orbit opens the conversation, a press on the plus opens the new habit, and the two targets meet with no overlap', async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      await page.goto('/')
      // WHY: on the Today view Orbit stands on the dial. It waits on the create button on the pages of a list, such as the All view. https://github.com/orbit-habits/orbit-tickets/issues/3771
      await page.getByRole('radio', { name: 'All', exact: true }).click()
      // WHY: while the All list loads, its skeleton has an Orbit of its own on the create button, and the list that replaces it brings Orbit there again, so the seat counts only once the list is there. https://github.com/orbit-habits/orbit-tickets/issues/3112
      await expect(page.getByRole('group', { name: en.habits.sectionLabel, exact: true }).getByRole('button', { name: /^Walk(,|$)/ })).toBeVisible({ timeout: 60_000 })
      await expect(page.locator('html')).toHaveAttribute('data-orbit-seat', 'plus', { timeout: 60_000 })
      const { talk, create } = await pressPoints(page)
      expect(talk!.length, 'Orbit has a target of 44 or more').toBeGreaterThanOrEqual(TARGET)
      expect(create!.length, 'the plus has a target of 44 or more').toBeGreaterThanOrEqual(TARGET)
      expect(Math.min(...create!) - Math.max(...talk!), 'the two targets meet at one line').toBeLessThanOrEqual(1)
      expect(talk!.every((x) => !create!.includes(x))).toBe(true)

      const box = (await page.locator('.k-plus').boundingBox())!
      const y = box.y + box.height / 2
      await page.mouse.click((Math.min(...talk!) + Math.max(...talk!)) / 2, y)
      await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible()
      await page.getByRole('button', { name: en.common.closeConversation, exact: true }).click()
      await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeHidden()

      await page.mouse.click((Math.min(...create!) + Math.max(...create!)) / 2, y)
      await expect(page.getByRole('textbox', { name: en.habits.flow.what.label, exact: true })).toBeVisible({ timeout: 60_000 })
    })
  })
}
