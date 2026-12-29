import type { Locator, Page } from '@playwright/test'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS } from '@orbit/shared/contracts/brand'
import { expect, test, WORDS } from './support'

const words = WORDS['pt-BR']

const HABITS = ['Ler dez páginas', 'Beber água', 'Meditar', 'Caminhar 30 minutos', 'Alongar', 'Escrever no diário', 'Dormir cedo']

// WHY: a phone held sideways, a computer at 200% zoom and one at 400% zoom are low windows. https://www.w3.org/WAI/WCAG22/Understanding/reflow.html
const WINDOWS = [
  { width: 844, height: 390 },
  { width: 683, height: 384 },
  { width: 640, height: 400 },
  { width: 720, height: 450 },
  { width: 932, height: 430 },
  { width: 320, height: 256 },
]

// WHY: a part is shown when its whole box is inside the dial and the window, under the tabs, and no other part lies on it. https://developer.mozilla.org/docs/Web/API/Document/elementFromPoint
async function shown(part: Locator) {
  return part.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const dial = element.closest('.k-dial')!.getBoundingClientRect()
    const scroller = element.closest('[data-shell-scroller]')!.getBoundingClientRect()
    const tabs = document.querySelector('[data-screen] > .k-top')!.getBoundingClientRect()
    const faults: string[] = []
    if (box.top < Math.max(dial.top, scroller.top, tabs.bottom) - 0.5) faults.push(`top ${Math.round(box.top)} is above the dial, the window or the tabs`)
    if (box.bottom > Math.min(dial.bottom, scroller.bottom) + 0.5) faults.push(`bottom ${Math.round(box.bottom)} is below the dial or the window`)
    if (box.left < Math.max(dial.left, 0) - 0.5 || box.right > Math.min(dial.right, innerWidth) + 0.5) faults.push('it leaves the sides')
    for (const [x, y] of [[0.5, 0.5], [0.15, 0.2], [0.85, 0.8]] as const) {
      const hit = document.elementFromPoint(box.left + box.width * x, box.top + box.height * y)
      if (!hit || !(element.contains(hit) || hit.contains(element))) faults.push(`covered by ${hit?.tagName.toLowerCase()}.${hit?.className}`)
    }
    return faults
  })
}

// WHY: Orbit is drawn above the page and takes no press, so the words that it covers come from its circle. https://developer.mozilla.org/docs/Web/API/Range/getClientRects
async function wordsUnderOrbit(page: Page) {
  return page.evaluate(({ share }) => {
    const orbit = document.querySelector('[data-scene-layer] .k-scene-flat, [data-scene-layer] canvas')
    if (!orbit) return ['no Orbit']
    const layer = orbit.closest<HTMLElement>('[data-scene-layer]')!
    const clip = Number(/inset\(([\d.]+)px/.exec(layer.style.clipPath)?.[1] ?? 0)
    const box = orbit.matches('canvas') ? document.querySelector('.k-dial .k-hub')!.getBoundingClientRect() : orbit.getBoundingClientRect()
    const radius = orbit.matches('canvas') ? 40 : box.width * share
    const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const scroller = document.querySelector('[data-shell-scroller]')!.getBoundingClientRect()
    const tabs = document.querySelector('[data-screen] > .k-top')!.getBoundingClientRect()
    const shownFrom = Math.max(scroller.top, tabs.bottom, clip)
    const lines: { text: string; rect: DOMRect }[] = []
    for (const element of document.querySelectorAll('[data-today-date-row] *, [data-list-filter] *, .k-dial .k-moon:not([data-away]) *')) {
      if (element instanceof HTMLInputElement) {
        lines.push({ text: element.value || element.placeholder, rect: element.getBoundingClientRect() })
        continue
      }
      if (element.childElementCount || !element.textContent.trim() || Number(getComputedStyle(element.closest('.k-moon') ?? element).opacity) < 0.5) continue
      const range = document.createRange()
      range.selectNodeContents(element)
      for (const rect of range.getClientRects()) lines.push({ text: element.textContent.trim(), rect })
    }
    return lines.filter(({ rect }) => rect.bottom > shownFrom && rect.top < scroller.bottom && rect.width > 0).filter(({ rect }) => {
      const x = Math.max(rect.left, Math.min(center.x, rect.right))
      const y = Math.max(rect.top, Math.min(center.y, rect.bottom))
      return y >= shownFrom && Math.hypot(center.x - x, center.y - y) < radius
    }).map(({ text, rect }) => `"${text.slice(0, 40)}" at ${Math.round(rect.top)}`)
  }, { share: ORBIT_MASCOT_PLANET_RADIUS / ORBIT_MASCOT_BOX_WIDTH })
}

// WHY: the first check of the day can open the streak celebration over the page, and a person closes it. https://developer.mozilla.org/docs/Web/API/HTMLDialogElement
async function closeCelebration(page: Page) {
  const close = page.getByRole('button', { name: words.celebration.close, exact: true })
  if (await close.waitFor({ timeout: 5000 }).then(() => true, () => false)) await close.click()
  await expect(close).toHaveCount(0)
}

async function expectFrontShown(page: Page, title: string) {
  const front = page.locator('.k-dial .k-moon[data-front]')
  await expect(front.locator('.k-txt b')).toHaveText(title)
  const parts = [
    ['name', front.locator('.k-txt b')],
    ['check', front.getByRole('button', { name: `${words.habits.logHabit}: ${title}`, exact: true })],
    ['skip', front.getByRole('button', { name: words.habits.actions.skip, exact: true })],
    ['reschedule', front.getByRole('button', { name: words.habits.actions.rescheduleAi, exact: true })],
    ['more', front.getByRole('button', { name: words.habits.actions.more, exact: true })],
  ] as const
  for (const [name, part] of parts) await expect.poll(() => shown(part), { message: `the ${name} of "${title}" is shown` }).toEqual([])
  await expect.poll(() => wordsUnderOrbit(page), { message: 'words under Orbit' }).toEqual([])
  const layout = await page.evaluate(() => {
    const scroller = document.querySelector('[data-shell-scroller]')!
    const dial = document.querySelector('.k-dial')!.getBoundingClientRect()
    const dock = document.querySelector('.k-page-dock')?.getBoundingClientRect()
    return { sideways: Math.max(scroller.scrollWidth - scroller.clientWidth, document.documentElement.scrollWidth - innerWidth), dockAbove: dock ? Math.round(dial.bottom - dock.top) : 0 }
  })
  expect(layout.sideways, 'sideways scroll').toBeLessThanOrEqual(0)
  expect(layout.dockAbove, 'the line under the dial stands over it by').toBeLessThanOrEqual(0)
}

test.use({ language: 'pt-BR' })

for (const viewport of WINDOWS) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport })

    test('Today opens with the habit in front whole in view, and a person turns the day and checks habits by mouse and by keyboard', async ({ page, today }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      for (const title of HABITS) expect((await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      const count = (done: number) => page.locator('[data-today-date-row]').getByText(words.habits.rowProgress.replace('{done}', String(done)).replace('{total}', String(HABITS.length)), { exact: true })
      const front = page.locator('.k-dial .k-moon[data-front]')
      await page.goto('/')
      await expect(front).toBeAttached()
      await expect(page.locator('[data-screen] > .k-top')).toBeInViewport()
      await expectFrontShown(page, HABITS[0]!)

      await front.locator('[data-dial-open]').focus()
      await page.keyboard.press('ArrowDown')
      await expectFrontShown(page, HABITS[1]!)
      await expect.poll(() => page.locator('.k-dial .k-moon').filter({ hasText: HABITS[0]! }).evaluate((moon) => {
        const name = moon.querySelector('.k-txt b')!.getBoundingClientRect()
        const dial = moon.closest('.k-dial')!.getBoundingClientRect()
        return name.top >= dial.top && name.bottom <= dial.bottom && Number(getComputedStyle(moon).opacity) > 0.99
      }), { message: 'the habit above the one in front stands in full light inside the dial' }).toBe(true)

      await today.log(HABITS[1]!).click()
      await closeCelebration(page)
      await expect(count(1)).toBeVisible()
      await expectFrontShown(page, HABITS[2]!)

      await front.getByRole('button', { name: `${words.habits.logHabit}: ${HABITS[2]}`, exact: true }).focus()
      await page.keyboard.press('Enter')
      await closeCelebration(page)
      await expect(count(2)).toBeVisible()
      await expectFrontShown(page, HABITS[3]!)

      const name = front.locator('.k-txt b')
      const dial = (await page.locator('.k-dial').boundingBox())!
      const box = (await name.boundingBox())!
      const [x, y] = [dial.x + dial.width * 0.6, box.y + box.height / 2]
      await page.mouse.move(x, y)
      await page.mouse.down()
      for (let step = 1; step <= 6; step += 1) await page.mouse.move(x, y - step * 12)
      await page.mouse.up()
      await expect(name, 'a drag on the dial turns the day').not.toHaveText(HABITS[3]!)
      await page.waitForTimeout(800)
      await expectFrontShown(page, (await name.textContent())!)

      const tabs = page.locator('[data-screen] > .k-top')
      const scrolled = () => page.locator('[data-shell-scroller]').evaluate((scroller) => scroller.scrollTop)
      const bar = (await tabs.boundingBox())!
      await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
      await page.mouse.wheel(0, -1000)
      await expect.poll(scrolled).toBe(0)
      await expect(page.locator('[data-today-date-row]')).toBeInViewport({ ratio: 1 })
      await page.mouse.wheel(0, 1000)
      await expect.poll(scrolled, 'a wheel outside the dial scrolls the page').toBeGreaterThan(0)
      await expect(tabs).toBeInViewport({ ratio: 1 })
      await expect(page.locator('[data-today-date-row]')).not.toBeInViewport({ ratio: 1 })
    })
  })
}
