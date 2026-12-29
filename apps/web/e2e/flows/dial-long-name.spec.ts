import type { Page } from '@playwright/test'
import { expect, test } from './support'

const WIDE_NAME = 'Tomar a vitamina depois do café'
const WINDOWS = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
]

test.use({ language: 'pt-BR', reducedMotion: 'reduce' })

async function readDial(page: Page, title: string) {
  const dial = page.locator('.k-dial')
  const front = dial.locator('.k-moon[data-front]')
  const name = front.locator('.k-txt b')
  await expect(name).toBeVisible({ timeout: 30_000 })
  await expect(front).toHaveAttribute('style', /transform:\s*translateY/, { timeout: 30_000 })
  await page.evaluate(() => document.fonts.ready)
  if (await name.textContent() !== title) {
    await dial.locator('[data-dial-open]').filter({ hasText: title }).click()
  }
  await expect(name).toHaveText(title)
  await expect.poll(() => front.evaluate((moon) => Math.abs(moon.getBoundingClientRect().top - moon.closest('.k-dial')!.querySelector('.k-hub')!.getBoundingClientRect().top))).toBeLessThanOrEqual(0.5)
  return front.evaluate((moon) => {
    const name = moon.querySelector<HTMLElement>('.k-txt b')!
    const bounds = name.getBoundingClientRect()
    const actions = moon.querySelector('.k-acts button')!.getBoundingClientRect()
    const above = moon.previousElementSibling!.querySelector('.k-txt b')!.getBoundingClientRect()
    const below = moon.nextElementSibling!.querySelector('.k-txt b')!.getBoundingClientRect()
    const checks = [...moon.parentElement!.querySelectorAll('.k-check')].map((check) => {
      const { left, width } = check.getBoundingClientRect()
      return left + width / 2
    })
    return {
      lines: Math.round(name.offsetHeight / Number.parseFloat(getComputedStyle(name).lineHeight)),
      below: below.top - actions.bottom,
      above: bounds.top - above.bottom,
      centerY: moon.getBoundingClientRect().top - moon.closest('.k-dial')!.getBoundingClientRect().top,
      align: Math.max(...checks) - Math.min(...checks),
      visible: [...moon.parentElement!.children].filter((habit) => Number(getComputedStyle(habit).opacity) > 0.99).length,
    }
  })
}

for (const viewport of WINDOWS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('a name on two lines keeps the same room on both sides of the habit in front', async ({ page }) => {
      test.setTimeout(120_000)
      const long = viewport.width < 1024 ? 'Tomar a vitamina' : WIDE_NAME
      const short = 'Ler'
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const habits = []
      for (const [index, title] of ['Café', long, 'Andar', 'Beber água', 'Limpar', 'Estudar', 'Meditar'].entries()) {
        const dueTime = `${String(index + 7).padStart(2, '0')}:00`
        const data = { title, dueTime, frequencyUnit: 'Day', frequencyQuantity: 1, isBadHabit: false }
        const created = await page.request.post('/api/habits', { data })
        expect(created.ok()).toBe(true)
        const { id } = (await created.json()) as { id: string }
        habits.push({ id, data })
      }
      expect((await page.request.post(`/api/habits/${habits[6]!.id}/log`, { data: {} })).ok()).toBe(true)
      await page.goto('/', { waitUntil: 'domcontentloaded' })
      const wrapped = await readDial(page, long)

      const { id, data } = habits[1]!
      expect((await page.request.put(`/api/habits/${id}`, { data: { ...data, title: short } })).ok()).toBe(true)
      await page.reload({ waitUntil: 'domcontentloaded' })
      const single = await readDial(page, short)

      expect(wrapped.lines, 'the long name has two lines').toBe(2)
      expect(single.lines, 'the short name has one line').toBe(1)
      expect.soft(Math.abs(wrapped.below - single.below), 'change in the gap below the buttons').toBeLessThanOrEqual(1)
      expect.soft(Math.abs(wrapped.above - single.above), 'change in the gap above the name').toBeLessThanOrEqual(1)
      expect.soft(wrapped.below, 'gap from the button target to the next name').toBeGreaterThanOrEqual(8)
      expect.soft(wrapped.visible, 'the same habits stay in full light').toBe(single.visible)
      expect.soft(Math.abs(wrapped.centerY - single.centerY), 'the front habit stays at the same height').toBeLessThanOrEqual(1)
      expect.soft(wrapped.align, 'the centers of the checks line up').toBeLessThanOrEqual(1)

      if (viewport.width === 1280) {
        for (const width of [1440, 1920]) {
          await page.setViewportSize({ width, height: 900 })
          await expect.poll(async () => (await readDial(page, short)).align, { message: `check centers at ${width}px` }).toBeLessThanOrEqual(1)
        }
      }
    })
  })
}
