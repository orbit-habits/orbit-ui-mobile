import type { Page } from '@playwright/test'
import { formatAPIDate } from '@orbit/shared/utils'
import { expect, test } from './support'

test.use({ viewport: { width: 360, height: 640 }, language: 'en' })

async function coveredWords(page: Page) {
  return page.evaluate(() => {
    const orbit = document.querySelector('[data-scene-layer] .k-scene-flat')
    const agenda = document.querySelector('[data-calendar-view="agenda"]')
    if (!orbit || !agenda) return ['no Orbit or no agenda']
    const shapes = [...orbit.querySelectorAll('path, circle, ellipse')].map((shape) => shape.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0)
    if (!shapes.length) return ['Orbit has no shape']
    const box = { left: Math.min(...shapes.map((s) => s.left)), right: Math.max(...shapes.map((s) => s.right)), top: Math.min(...shapes.map((s) => s.top)), bottom: Math.max(...shapes.map((s) => s.bottom)) }
    const covered: string[] = []
    const walker = document.createTreeWalker(agenda, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) {
        if (line.right <= box.left || line.left >= box.right || line.bottom <= box.top || line.top >= box.bottom) continue
        covered.push(`"${node.textContent.trim()}" (${Math.round(line.top)}-${Math.round(line.bottom)}) under Orbit (${Math.round(box.top)}-${Math.round(box.bottom)})`)
      }
    }
    return covered
  })
}

async function orbitAboveLine(page: Page) {
  return page.evaluate(() => {
    const shapes = [...document.querySelectorAll('[data-scene-layer] .k-scene-flat path, [data-scene-layer] .k-scene-flat circle, [data-scene-layer] .k-scene-flat ellipse')].map((shape) => shape.getBoundingClientRect()).filter((box) => box.width > 0 && box.height > 0)
    const row = document.querySelector('.k-nowline')?.getBoundingClientRect()
    if (!shapes.length || !row) return null
    return Math.round(row.top + row.height / 2 - 1 - Math.max(...shapes.map((s) => s.bottom)))
  })
}

async function openAgenda(page: Page, title: string) {
  await page.goto('/calendar?view=agenda')
  await expect(page.getByRole('button', { name: new RegExp(`^${title}`) }).first()).toBeVisible()
  await expect(page.locator('[data-scene="nowline"]')).toBeVisible()
  await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(500)
}

for (const { title, time } of [
  { title: 'Drink 2 liters of water', time: '08:00' },
  { title: 'Water the plants on the balcony and the garden', time: '00:00' },
]) {
  test(`in the agenda at 360 wide, Orbit stands on the line of now and covers no word of "${title}"`, async ({ page }) => {
    expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
    const created = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: formatAPIDate(new Date()), dueTime: time } })
    expect(created.ok()).toBe(true)
    await openAgenda(page, title)
    expect(await coveredWords(page)).toEqual([])
    const gap = await orbitAboveLine(page)
    expect(gap, 'points between the lowest point of Orbit and the line of now').not.toBeNull()
    expect(Math.abs(gap!), `Orbit stands ${gap} points above the line of now`).toBeLessThanOrEqual(2)
  })
}
