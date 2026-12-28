import type { Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

type Box = { left: number; top: number; right: number; bottom: number; width: number }

const NAMES = {
  en: ['Gym Mon Wed Fri 7 am', 'Gym on Monday Wednesday Friday'],
  'pt-BR': ['Academia seg qua sex', 'Academia seg qua sex bem cedo'],
} as const

async function addHabit(page: Page, data: object) {
  expect((await page.request.post('/api/habits', { data })).ok()).toBe(true)
}

async function open(page: Page, path: string, width: number, height: number) {
  await page.setViewportSize({ width, height })
  await page.goto(path)
  await page.evaluate(() => document.fonts.ready)
}

async function spanOfVisibleParts(page: Page) {
  return page.locator('#orbit-main').evaluate((main) => {
    const boxes = [...main.querySelectorAll('*')]
      .filter((element) => element.childElementCount === 0 && element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !element.closest('.sr-only') && getComputedStyle(element).position !== 'fixed')
      .map((element) => element.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
    return Math.max(...boxes.map((box) => box.right)) - Math.min(...boxes.map((box) => box.left))
  })
}

async function sidewaysScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
}

async function frontHabitNameGeometry(page: Page) {
  const name = page.locator('.k-moon.k-on .k-txt b')
  await expect(name).toBeVisible()
  return name.evaluate((element) => {
    const box = (target: Element | null): Box | null => {
      if (!target) return null
      const { left, top, right, bottom, width } = target.getBoundingClientRect()
      return { left, top, right, bottom, width }
    }
    const range = document.createRange()
    range.selectNodeContents(element)
    const lines = [...range.getClientRects()].filter((line) => line.width > 0)
    const own = element.getBoundingClientRect()
    const moon = element.closest('.k-moon')
    const zoom = Number.parseFloat(getComputedStyle(element.closest('.k-dial') ?? element).zoom) || 1
    return {
      box: box(element)!,
      width: own.width / zoom,
      size: Number.parseFloat(getComputedStyle(element).fontSize),
      cut: lines.some((line) => line.top >= own.bottom - 2 || line.right > own.right + 1),
      lines: new Set(lines.map((line) => Math.round(line.top))).size,
      textEnd: Math.max(...lines.map((line) => line.right)),
      check: box(moon?.querySelector(':scope > .k-check') ?? null)!,
      acts: box(moon?.querySelector('.k-acts') ?? null),
    }
  })
}

const touches = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language })

    test(`the name of the habit in front shows whole in a laptop window (${language})`, async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      for (const title of NAMES[language]) {
        const habits = (await (await page.request.get('/api/habits?pageSize=50')).json()) as { items: { id: string }[] }
        for (const habit of habits.items) expect((await page.request.delete(`/api/habits/${habit.id}`)).ok()).toBe(true)
        await addHabit(page, { title, frequencyUnit: 'Day', frequencyQuantity: 1 })
        for (const [width, height] of [[1024, 640], [1024, 768], [1280, 720], [1280, 800]] as const) {
          await open(page, '/', width, height)
          await expect(page.getByRole('button', { name: new RegExp(`: ${title}$`) }).first()).toBeVisible()
          const name = await frontHabitNameGeometry(page)
          const where = `"${title}" at ${width}x${height}`
          expect(name.cut, `${where}: the name is whole`).toBe(false)
          expect(name.lines, `${where}: the name takes at most 2 lines`).toBeLessThanOrEqual(2)
          expect(name.width, `${where}: the name has at least 260`).toBeGreaterThanOrEqual(259.5)
          expect(name.size, `${where}: letters of 28`).toBe(28)
          expect(touches(name.box, name.check), `${where}: the name touches its check`).toBe(false)
          if (name.acts) expect(touches(name.box, name.acts), `${where}: the name touches its buttons`).toBe(false)
          expect(name.check.left - name.textEnd, `${where}: the check stays near the name`).toBeLessThanOrEqual(120)
          expect(await sidewaysScroll(page), `${where}: no sideways scroll`).toBe(0)
        }
      }
    })

    test(`on a wide monitor each page is one group and each check stays near its habit (${language})`, async ({ page }) => {
      const words = WORDS[language]
      const [title] = NAMES[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      await addHabit(page, { title, frequencyUnit: 'Day', frequencyQuantity: 1 })
      await addHabit(page, { title: `${title} 2`, isGeneral: true })

      for (const [width, height] of [[1920, 1080], [3440, 1440]] as const) {
        await open(page, '/', width, height)
        const name = await frontHabitNameGeometry(page)
        expect(name.check.left - name.textEnd, `Today at ${width}: the check of the front habit stays near its name`).toBeLessThanOrEqual(400)
        // WHY: Orbit flies to its seat after the first paint, so the page is measured once it has settled. https://playwright.dev/docs/test-assertions#expectpoll
        await expect.poll(() => spanOfVisibleParts(page), { message: `Today at ${width}: one group` }).toBeLessThanOrEqual(1440)
        expect(await sidewaysScroll(page), `Today at ${width}: no sideways scroll`).toBe(0)
        for (const path of ['/calendar', '/progress', '/profile']) {
          await open(page, path, width, height)
          await expect(page.locator('#orbit-main [data-screen]').first()).toBeVisible()
          await expect.poll(() => spanOfVisibleParts(page), { message: `${path} at ${width}: one group` }).toBeLessThanOrEqual(1440)
          expect(await sidewaysScroll(page), `${path} at ${width}: no sideways scroll`).toBe(0)
        }
      }

      for (const [width, height] of [[1366, 768], [1920, 1080], [3440, 1440]] as const) {
        await open(page, '/', width, height)
        for (const [view, shown] of [[words.habits.viewAll, title], [words.habits.viewGeneral, `${title} 2`]] as const) {
          await page.getByRole('radio', { name: view, exact: true }).click()
          const row = page.locator('[data-testid="habit-row"]').filter({ has: page.getByText(shown, { exact: true }) }).first()
          await expect(row).toBeVisible()
          const box = (await row.boundingBox())!
          const mark = (await row.locator('.k-mark').boundingBox())!
          const check = (await row.getByTestId('habit-status-toggle').boundingBox())!
          expect(box.width, `${view} at ${width}: a row is at most 720`).toBeLessThanOrEqual(720)
          expect(check.x + check.width - mark.x, `${view} at ${width}: the check stays near the mark of its habit`).toBeLessThanOrEqual(720)
          expect(await sidewaysScroll(page), `${view} at ${width}: no sideways scroll`).toBe(0)
        }
      }
    })

    test(`the plans keep the title clear of the back arrow and every action inside the window (${language})`, async ({ page }) => {
      const words = WORDS[language]
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      for (const [width, height] of [[1024, 768], [1180, 820]] as const) {
        await open(page, '/upgrade', width, height)
        const screen = page.locator('[data-upgrade-screen]')
        const stay = screen.getByRole('link', { name: words.upgrade.convert.stayFree, exact: true })
        await expect(stay).toBeVisible()
        // WHY: the API of factory/app.mjs has no Stripe key, so the plans end on their error, with the same title, back arrow and actions. https://docs.stripe.com/keys
        await expect(screen.getByRole('button', { name: words.upgrade.plans.retry, exact: true })).toBeVisible()
        const back = (await page.locator('[data-screen="moment"] > .k-top button').first().boundingBox())!
        await expect.poll(async () => (await screen.locator('.k-big').first().boundingBox())!.y, { message: `plans at ${width}x${height}: the title starts under the back arrow` }).toBeGreaterThanOrEqual(back.y + back.height)
        const outside = await screen.locator('button, a, [role="radio"]').evaluateAll((actions) => actions
          .filter((action) => action.checkVisibility())
          .filter((action) => { const box = action.getBoundingClientRect(); return box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight })
          .map((action) => action.textContent.trim()))
        expect(outside, `plans at ${width}x${height}: each action is inside the window`).toEqual([])
        expect(await sidewaysScroll(page)).toBe(0)
      }
    })

    test(`Orbit stands whole on Orbit Wrapped in a small window (${language})`, async ({ page }) => {
      await expectOrbitWhole(page, '/wrapped')
    })
  })
}

test.describe('lifetime plan', () => {
  test.use({ person: 'pro', language: 'pt-BR' })

  test('Orbit stands whole on the plan of a lifetime account in a small window', async ({ page }) => {
    await expectOrbitWhole(page, '/upgrade', WORDS['pt-BR'].upgrade.billing.plan.lifetimeHint)
  })
})

async function expectOrbitWhole(page: Page, path: string, shown?: string) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  for (const [width, height] of [[1024, 768], [1100, 800]] as const) {
    await open(page, path, width, height)
    if (shown) await expect(page.getByText(shown, { exact: true }).first()).toBeVisible()
    const orbit = page.locator('[data-scene-layer] .k-scene-flat')
    await expect(orbit).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(500)
    const box = (await orbit.boundingBox())!
    const screen = (await page.locator('#orbit-main [data-screen="moment"]').first().boundingBox())!
    const where = `${path} at ${width}x${height}`
    expect(box.x, `${where}: Orbit starts inside the page`).toBeGreaterThanOrEqual(screen.x)
    expect(box.x + box.width, `${where}: Orbit ends inside the page`).toBeLessThanOrEqual(screen.x + screen.width + 0.5)
    expect(box.y, `${where}: Orbit starts inside the window`).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height, `${where}: Orbit ends inside the window`).toBeLessThanOrEqual(height)
    expect(await sidewaysScroll(page)).toBe(0)
  }
}
