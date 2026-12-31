import type { Locator, Page } from '@playwright/test'
import { settleAnimations } from '../layout/settle-animations'
import { expect, test } from './support'

test.describe.configure({ mode: 'default' })

async function create(page: Page, path: string, data: object) {
  const response = await page.request.post(path, { data })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { id: string }).id
}

async function checkMenu(page: Page, target: Locator, name: string, key: string) {
  await target.hover()
  const box = (await target.boundingBox())!
  const x = Math.round(box.x + Math.min(60, box.width / 2))
  const y = Math.round(box.y + box.height / 2)
  await page.mouse.click(x, y, { button: 'right' })
  const menu = page.getByRole('menu', { name, exact: true })
  await expect(menu).toBeVisible()
  await menu.evaluate(settleAnimations)
  const panel = (await menu.boundingBox())!
  const dx = Math.max(panel.x - x, x - panel.x - panel.width, 0)
  const dy = Math.max(panel.y - y, y - panel.y - panel.height, 0)
  expect(Math.hypot(dx, dy), `${name} menu distance in pixels`).toBeLessThanOrEqual(8)
  expect(panel.x).toBeGreaterThanOrEqual(0)
  expect(panel.y).toBeGreaterThanOrEqual(0)
  expect(panel.x + panel.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(panel.y + panel.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await target.press(key)
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(target).toBeFocused()
}

async function checkTabs(page: Page, target: Locator, destination: string) {
  const original = page.url()
  await expect(target).toHaveAttribute('href', destination, { timeout: 60_000 })
  await expect(target).toHaveAttribute('draggable', 'false')
  for (const click of [{ modifiers: ['ControlOrMeta' as const] }, { button: 'middle' as const }]) {
    const opened = page.context().waitForEvent('page', { timeout: 45_000 })
    await target.click(click)
    const tab = await opened
    try {
      await tab.waitForURL(destination, { waitUntil: 'commit', timeout: 60_000 })
      expect(tab.url()).toBe(new URL(destination, original).href)
      expect(page.context().pages()).toHaveLength(2)
      expect(page.url()).toBe(original)
    } finally {
      await tab.close()
    }
  }
}

async function dragDown(page: Page, rows: Locator, path: string) {
  const original = page.url()
  const first = rows.first()
  await first.hover()
  const from = (await first.boundingBox())!
  const to = (await rows.nth(1).boundingBox())!
  const href = await first.getAttribute('href')
  const x = from.x + from.width / 2
  await page.mouse.move(x, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, from.y + from.height / 2 + 12, { steps: 3 })
  await expect(page.locator('[data-dragging=true], [data-sortable-dragging=true]').first()).toBeVisible()
  await page.mouse.move(x, to.y + to.height / 2, { steps: 12 })
  const saved = page.waitForResponse((res) => res.url().endsWith(path) && res.request().method() === 'PUT', { timeout: 45_000 })
  await page.mouse.up()
  expect((await saved).ok()).toBe(true)
  await expect(rows.nth(1)).toHaveAttribute('href', href!)
  expect(page.url()).toBe(original)
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
  test.describe(`${viewport.width} by ${viewport.height}`, () => {
    test.use({ viewport })

    test('habit menus follow the pointer and detail links keep the first tab in place', async ({ page }) => {
      test.setTimeout(600_000)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const date = new Date().toLocaleDateString('en-CA')
      const daily = { frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: date }
      const read = await create(page, '/api/habits', { title: 'Read books', ...daily })
      const walk = await create(page, '/api/habits', { title: 'Walk outside', ...daily })
      const call = await create(page, '/api/habits', { title: 'Call dentist', isGeneral: true })
      await create(page, '/api/habits', { title: 'Pick a book', isGeneral: true })
      const goal = await create(page, '/api/goals', { title: 'Run a race', targetValue: 10, unit: 'km' })
      await create(page, '/api/goals', { title: 'Hike', targetValue: 20, unit: 'km' })
      const habit = (id: string) => `/habits/${id}?date=${date}`
      const row = (name: string) => page.getByTestId('habit-row').filter({ hasText: name }).locator('[data-habit-row-body]')
      await page.goto('/')
      await page.locator('.k-dial[data-seats-ready]').waitFor()
      await page.getByRole('radio', { name: 'All', exact: true }).click()
      await checkMenu(page, row('Read books'), 'Read books', 'Shift+F10')
      await checkTabs(page, row('Read books'), habit(read))
      await page.getByRole('radio', { name: 'General', exact: true }).click()
      await checkMenu(page, row('Call dentist'), 'Call dentist', 'ContextMenu')
      await checkTabs(page, row('Call dentist'), habit(call))
      await dragDown(page, page.locator('[data-sortable-habit] a[data-habit-row-body]'), '/api/habits/reorder')

      await page.getByRole('radio', { name: 'Today', exact: true }).click()
      const moon = (id: string) => page.locator(`.k-moon[data-habit-id="${id}"] [data-dial-open]`)
      const front = page.locator('[data-front] [data-dial-open]')
      await expect(front).toContainText('Read books')
      await checkMenu(page, moon(read), 'Read books', 'ContextMenu')
      await checkMenu(page, moon(walk), 'Walk outside', 'Shift+F10')
      await expect(front).toContainText('Read books')
      await checkTabs(page, front, habit(read))
      await moon(walk).click()
      await expect(front).toContainText('Walk outside')

      await page.goto('/calendar')
      await checkTabs(page, page.getByTestId('calendar-day-detail').locator('.k-open').filter({ hasText: 'Read books' }), habit(read))
      await page.getByRole('radio', { name: 'Agenda', exact: true }).click()
      const agenda = page.getByTestId('calendar-agenda-view').getByRole('link', { name: /^Read books/ }).first()
      await expect(agenda).toHaveAttribute('href', habit(read))
      await agenda.click()
      await expect(page.getByRole('dialog').getByText('Read books', { exact: true })).toBeVisible()
      await page.goto('/progress/goals')
      await expect(page.getByText('Drag to reorder', { exact: true })).toBeVisible({ timeout: 60_000 })
      await checkTabs(page, page.locator(`[data-goal-id="${goal}"]`), `/progress/goals/${goal}`)
      await dragDown(page, page.locator('a[data-goal-id]'), '/api/goals/reorder')
    })
  })
}
