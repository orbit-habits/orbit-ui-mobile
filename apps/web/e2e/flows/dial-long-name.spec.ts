import type { Page } from '@playwright/test'
import { expect, test } from './support'

const NAME = 'Tomar a vitamina'
const WIDE_NAME = 'Tomar a vitamina depois do café'
const PHONE_WINDOW = { width: 390, height: 844 }
const WINDOWS = [
  { width: 360, height: 640 },
  PHONE_WINDOW,
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
]

test.use({ person: 'pro', language: 'pt-BR', reducedMotion: 'reduce' })

async function readDial(page: Page, title: string) {
  const dial = page.locator('.k-dial')
  const front = dial.locator('.k-moon[data-front]')
  const name = front.locator('.k-txt b')
  await expect(name).toBeVisible({ timeout: 90_000 })
  await expect(front).toHaveAttribute('style', /transform:\s*translateY/, { timeout: 90_000 })
  await page.evaluate(() => document.fonts.ready)
  if (await name.textContent() !== title) {
    await dial.locator('[data-dial-open]').filter({ hasText: title }).click()
  }
  await expect(name).toHaveText(title)
  await expect.poll(() => front.evaluate((moon) => Math.abs(moon.getBoundingClientRect().top - moon.closest('.k-dial')!.querySelector('.k-hub')!.getBoundingClientRect().top))).toBeLessThanOrEqual(0.5)
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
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
    const lit = [...moon.parentElement!.children].filter((habit) => Number(getComputedStyle(habit).opacity) > 0.99)
    return {
      fromFront: lit.length - lit.indexOf(moon),
      lines: Math.round(name.offsetHeight / Number.parseFloat(getComputedStyle(name).lineHeight)),
      below: below.top - actions.bottom,
      above: bounds.top - above.bottom,
      centerY: moon.getBoundingClientRect().top - moon.closest('.k-dial')!.getBoundingClientRect().top,
      align: Math.max(...checks) - Math.min(...checks),
      visible: lit.length,
    }
  })
}

async function measureWindows(page: Page, title: string, windows = WINDOWS) {
  const readings = new Map<number, Awaited<ReturnType<typeof readDial>>>()
  for (const viewport of windows) {
    await page.setViewportSize(viewport)
    await expect(page.locator('.k-dial')).toHaveAttribute('data-layout', viewport.width >= 1024 ? 'wide' : viewport.width < 374 ? 'small' : 'phone', { timeout: 90_000 })
    await expect(page.locator('[data-today-ai-slot]')).toBeVisible()
    readings.set(viewport.width, await readDial(page, title))
  }
  return readings
}

async function measurePhoneAfterWide(page: Page, title: string, before: Awaited<ReturnType<typeof readDial>>) {
  const after = (await measureWindows(page, title, [PHONE_WINDOW])).get(PHONE_WINDOW.width)!
  expect(after.fromFront, 'three habits below the front stay in full light after the resize').toBe(4)
  expect(Math.abs(after.centerY - before.centerY), 'the front returns to its height at 390px').toBeLessThanOrEqual(1)
  return after
}

test('a name on two lines keeps the same room on both sides of the habit in front', async ({ page }) => {
  test.setTimeout(360_000)
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  // WHY: The account reset keeps this preference. Without the summary, a fifth habit fits at 360px. https://github.com/orbit-habits/orbit-tickets/issues/3202
  expect((await page.request.put('/api/profile/ai-summary', { data: { enabled: true } })).ok()).toBe(true)
  const habits = []
  for (const [index, title] of ['Café', NAME, 'Andar', 'Beber água', 'Limpar', 'Estudar', 'Meditar'].entries()) {
    const dueTime = `${String(index + 7).padStart(2, '0')}:00`
    const data = { title, dueTime, frequencyUnit: 'Day', frequencyQuantity: 1, isBadHabit: false }
    const created = await page.request.post('/api/habits', { data })
    expect(created.ok()).toBe(true)
    const { id } = (await created.json()) as { id: string }
    habits.push({ id, data })
  }
  expect((await page.request.post(`/api/habits/${habits[6]!.id}/log`, { data: {} })).ok()).toBe(true)
  const { id, data } = habits[1]!
  const rename = async (title: string) => {
    expect((await page.request.put(`/api/habits/${id}`, { data: { ...data, title } })).ok()).toBe(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
  }
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const vitamin = await measureWindows(page, NAME)
  const vitaminAfterResize = await measurePhoneAfterWide(page, NAME, vitamin.get(PHONE_WINDOW.width)!)
  await rename(WIDE_NAME)
  const wide = await measureWindows(page, WIDE_NAME, WINDOWS.filter(({ width }) => width >= 1024))
  await rename('Ler')
  const short = await measureWindows(page, 'Ler')
  const shortAfterResize = await measurePhoneAfterWide(page, 'Ler', short.get(PHONE_WINDOW.width)!)
  expect(Math.abs(vitaminAfterResize.centerY - shortAfterResize.centerY), 'the name does not change the front height after the resize').toBeLessThanOrEqual(1)

  for (const { width } of WINDOWS) {
    await test.step(`spacing at ${width}px`, async () => {
      const single = short.get(width)!
      const original = vitamin.get(width)!
      const wrapped = wide.get(width) ?? original
      expect(wrapped.lines, 'the long name has two lines').toBe(2)
      expect(single.lines, 'the short name has one line').toBe(1)
      for (const reading of new Set([single, original, wrapped])) {
        expect.soft(reading.fromFront, 'the front habit and the next three are in full light').toBe(4)
        expect.soft(reading.visible, 'the same habits stay in full light').toBe(single.visible)
        expect.soft(reading.below, 'gap from the button target to the next name').toBeGreaterThanOrEqual(8)
        expect.soft(reading.align, 'the centers of the checks line up').toBeLessThanOrEqual(1)
        expect.soft(Math.abs(reading.below - single.below), 'change in the gap below the buttons').toBeLessThanOrEqual(1)
        expect.soft(Math.abs(reading.above - single.above), 'change in the gap above the name').toBeLessThanOrEqual(1)
        expect.soft(Math.abs(reading.centerY - single.centerY), 'the front habit stays at the same height').toBeLessThanOrEqual(1)
      }
    })
  }
  for (const width of [1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(async () => (await readDial(page, 'Ler')).align, { message: `check centers at ${width}px` }).toBeLessThanOrEqual(1)
  }
})
