import type { Locator, Page } from '@playwright/test'
import { expect, test, WORDS } from './support'
import { contrast, hoverFaults } from './hover-sweep'

const words = WORDS.en
// WHY: the orange fill steps to its own hover token, 1.12:1 from rest, so the 1.2:1 step of a pill does not hold it. https://atlassian.design/foundations/color
const ORANGE_FILLS = [[196, 83, 15, 1], [255, 255, 255, 1]]

async function paint(word: Locator) {
  return word.evaluate((element) => {
    const style = getComputedStyle(element)
    return { color: style.color, line: style.textDecorationLine, shadow: style.boxShadow, fill: style.backgroundColor }
  })
}

const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)

async function paperOf(word: Locator) {
  return word.evaluate((element) => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const fill = getComputedStyle(node).backgroundColor
      if (!fill.startsWith('rgba(0, 0, 0, 0)') && fill !== 'transparent') return fill
    }
    return getComputedStyle(document.body).backgroundColor
  })
}

async function expectRedWordToStepUnderPointer(page: Page, word: Locator, place: string) {
  await expect(word).toBeVisible()
  await page.mouse.move(2, 2)
  // WHY: a hover takes at most 240 ms in DESIGN.md (Hover), so 450 ms shows the end state. https://github.com/orbit-habits/orbit-tickets/issues/3171
  await page.waitForTimeout(450)
  const box = (await word.boundingBox())!
  const clip = { x: Math.floor(box.x - 12), y: Math.floor(box.y - 12), width: Math.ceil(box.width + 24), height: Math.ceil(box.height + 24) }
  const rest = await paint(word)
  const resting = await page.screenshot({ clip, caret: 'hide' })
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(450)
  const under = await paint(word)
  const hovered = await page.screenshot({ clip, caret: 'hide' })
  expect(resting.equals(hovered), `${place}: the red word looks the same under the pointer (${JSON.stringify(rest)})`).toBe(false)
  expect(under.shadow, `${place}: the red word paints a box under the pointer`).toBe('none')
  expect(under.fill, `${place}: the red word fills a box under the pointer`).toBe('rgba(0, 0, 0, 0)')
  expect(under.line, `${place}: the red word does not underline under the pointer`).toContain('underline')
  const paper = rgb(await paperOf(word))
  expect(contrast(rgb(under.color), paper), `${place}: the red word under the pointer`).toBeGreaterThanOrEqual(4.5)
  expect((await word.boundingBox())!, `${place}: the red word moves under the pointer`).toEqual(box)
  await page.mouse.move(2, 2)
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`with a mouse at 1440 by 900 in ${theme}`, () => {
    test.use({ viewport: { width: 1440, height: 900 } })

    test(`the red Delete word of a sheet underlines under the pointer, with no box, and stays readable (${theme})`, async ({ page }) => {
      test.setTimeout(180_000)
      expect((await page.request.put('/api/profile/theme-preference', { data: { themePreference: theme } })).ok()).toBe(true)
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      const created = await page.request.post('/api/goals', { data: { title: 'Run a 10k', targetValue: 10, unit: 'km' } })
      expect(created.ok()).toBe(true)
      const { id } = (await created.json()) as { id: string }

      await page.goto(`/progress/goals/${id}`)
      await expect(page.getByRole('heading', { name: /Run a 10k/ })).toBeVisible({ timeout: 30_000 })
      await page.getByRole('button', { name: words.habits.actions.more, exact: true }).first().click()
      await page.getByRole('menuitem', { name: words.goals.detail.delete }).click()
      const sheet = page.getByRole('dialog')
      const red = sheet.getByRole('button', { name: words.goals.detail.delete, exact: true })
      await expect(red).toBeVisible()
      await page.waitForTimeout(800)
      await expectRedWordToStepUnderPointer(page, red, `goal sheet in ${theme}`)
      const { faults } = await hoverFaults(page, `Delete goal sheet in ${theme}`, ORANGE_FILLS)
      expect(faults).toEqual([])
      await page.screenshot({ path: `test-results/red-word-hovers-${theme}.png` })
    })
  })
}
