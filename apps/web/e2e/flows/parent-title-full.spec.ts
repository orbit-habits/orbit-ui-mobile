import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Page } from '@playwright/test'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'pt-BR' })

const PARENT = 'Beber 2 litros de água'
const PLAIN = 'Beber 2 litros de chá'

async function createHabit(page: Page, title: string) {
  const response = await page.request.post('/api/habits', {
    data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: new Date().toLocaleDateString('en-CA') },
  })
  expect(response.ok(), `create ${title}: ${response.status()}`).toBe(true)
  return ((await response.json()) as { id: string }).id
}

function titleIsWhole(page: Page, title: string) {
  return page.locator(`[data-testid="habit-row"][data-habit-title="${title}"] [data-personal-text]`).first().evaluate((element: HTMLElement) =>
    element.scrollHeight <= element.clientHeight + 1
    && [element, ...element.querySelectorAll('span')].every((part) => part.scrollWidth <= part.clientWidth))
}

test('a habit with a sub-habit shows its full name at 360 wide, as a habit without one does', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const parentId = await createHabit(page, PARENT)
  expect((await page.request.post(`/api/habits/${parentId}/sub-habits`, { data: { title: 'Manhã' } })).ok()).toBe(true)
  await createHabit(page, PLAIN)

  await page.goto('/')
  const list = page.locator('[data-habit-list]').filter({ visible: true })
  await expect(list).toBeVisible()
  const parentRow = list.locator(`[data-testid="habit-row"][data-habit-title="${PARENT}"]`)
  await expect(parentRow).toBeVisible()
  await expect(list.locator('[data-testid="habit-row"][data-habit-title="Manhã"]')).toBeVisible()
  await expect(parentRow.getByRole('button', { name: ptBR.common.collapse, exact: true })).toBeVisible()

  await expect.poll(() => titleIsWhole(page, PLAIN)).toBe(true)
  await expect.poll(() => titleIsWhole(page, PARENT)).toBe(true)
})
