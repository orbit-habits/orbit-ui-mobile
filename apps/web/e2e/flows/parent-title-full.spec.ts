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

function cutParts(page: Page, title: string) {
  return page.locator(`[data-testid="habit-row"][data-habit-title="${title}"] [data-personal-text]`).first().evaluate((element: HTMLElement) => {
    const cut: string[] = []
    // WHY: a word keeps 4px of padding below its line so that a tail is not cut, and that padding counts in scrollHeight. A drawn line is cut only when its text lies outside the box. https://developer.mozilla.org/en-US/docs/Web/API/Range/getClientRects
    const box = element.getBoundingClientRect()
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = document.createRange()
      text.selectNodeContents(node)
      for (const line of text.getClientRects()) {
        if (line.height > 0 && (line.bottom > box.bottom + 1 || line.top < box.top - 1)) cut.push(`line ${line.top.toFixed(1)}-${line.bottom.toFixed(1)} outside ${box.top.toFixed(1)}-${box.bottom.toFixed(1)}`)
      }
    }
    for (const part of [element, ...element.querySelectorAll<HTMLElement>('span')]) {
      if (part.scrollWidth > part.clientWidth) cut.push(`${part.tagName}.${part.className} ${part.scrollWidth}>${part.clientWidth} ${getComputedStyle(part).display}`)
    }
    return cut.join('; ')
  })
}

test('a habit with a sub-habit shows its full name at 360 wide, as a habit without one does', async ({ page }) => {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const parentId = await createHabit(page, PARENT)
  expect((await page.request.post(`/api/habits/${parentId}/sub-habits`, { data: { title: 'Manhã' } })).ok()).toBe(true)
  await createHabit(page, PLAIN)

  await page.goto('/')
  const front = page.locator('.k-moon[data-front] .k-txt b')
  await expect(front).toBeVisible()
  await expect(front).toHaveText(PARENT)
  await page.evaluate(() => document.fonts.ready)
  await expect.poll(() => front.evaluate((name) => {
    const line = parseFloat(getComputedStyle(name).lineHeight)
    return {
      lines: Math.round(name.scrollHeight / line),
      visible: Math.round(name.clientHeight / line),
      fitsWidth: name.scrollWidth <= name.clientWidth,
    }
  })).toEqual({ lines: 2, visible: 2, fitsWidth: true })

  await page.getByRole('radio', { name: ptBR.habits.viewAll, exact: true }).click()
  const list = page.locator('[data-habit-list]').filter({ visible: true })
  await expect(list).toBeVisible()
  const parentRow = list.locator(`[data-testid="habit-row"][data-habit-title="${PARENT}"]`)
  await expect(parentRow).toBeVisible()
  await expect(list.locator('[data-testid="habit-row"][data-habit-title="Manhã"]')).toBeVisible()
  await expect(parentRow.getByRole('button', { name: ptBR.common.collapse, exact: true })).toBeVisible()

  await expect.poll(() => cutParts(page, PLAIN)).toBe('')
  await expect.poll(() => cutParts(page, PARENT)).toBe('')
})
