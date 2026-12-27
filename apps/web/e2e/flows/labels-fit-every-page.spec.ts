import { readLabelFaults } from './label-faults'
import { expect, test, WORDS } from './support'

const PAGES = [
  '/', '/calendar', '/progress', '/progress/streak', '/progress/goals', '/progress/achievements',
  '/profile', '/profile/account', '/profile/preferences', '/profile/notifications', '/profile/ai',
  '/search', '/notifications', '/support', '/upgrade', '/about', '/habits/new', '/wrapped', '/chat',
] as const
const HABIT = 'Read before the evening walk'
const GOAL = 'Run a 10k'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(`at 360 by 640 in ${language}`, () => {
    test.use({ viewport: { width: 360, height: 640 }, language })

    test('no label of any page wraps, is cut or ends in an ellipsis', async ({ page }) => {
      test.setTimeout(600_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const dueDate = new Date().toLocaleDateString('en-CA')
      const created = await page.request.post('/api/habits', { data: { title: HABIT, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })
      expect(created.ok()).toBe(true)
      const { id } = (await created.json()) as { id: string }
      expect((await page.request.post(`/api/habits/${id}/sub-habits`, { data: { title: 'Drink water', dueDate } })).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: 'Stretch', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate } })).ok()).toBe(true)
      expect((await page.request.post('/api/goals', { data: { title: GOAL, targetValue: 10, unit: 'km' } })).ok()).toBe(true)
      const { email } = (await (await page.request.get('/api/profile')).json()) as { email: string }
      const typed = [HABIT, 'Drink water', 'Stretch', GOAL, email, email.split('@')[0]!]

      const words = WORDS[language]
      const menus: Record<string, string> = { '/': words.habits.listOptions, '/calendar': words.calendar.options }
      const faults: Record<string, string[]> = {}
      const look = async (place: string) => {
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(600)
        const found = await page.evaluate(readLabelFaults, typed)
        if (found.length > 0) faults[place] = found
      }
      for (const path of [...PAGES, `/habits/${id}`]) {
        await page.goto(path)
        await expect(page.locator('h1, h2, [data-flow-screen]').filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 })
        await expect(page.locator('[data-page-skeleton], [aria-busy="true"]')).toHaveCount(0, { timeout: 30_000 })
        await look(path)
        const menu = menus[path]
        if (menu) {
          await page.getByRole('button', { name: menu, exact: true }).first().click()
          await expect(page.getByRole('menu').or(page.getByRole('dialog')).first()).toBeVisible()
          await look(`${path} ${menu}`)
          await page.keyboard.press('Escape')
        }
      }
      expect(faults).toEqual({})
    })
  })
}
