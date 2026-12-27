import type { Page } from '@playwright/test'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS } from '@orbit/shared/contracts/brand'
import { expect, test } from './support'

const PAGES = [
  { name: 'Profile with its message quota', path: '/profile' },
  { name: 'Achievements with the XP bar', path: '/progress/achievements' },
] as const

async function wordsUnderOrbitAboveTheBar(page: Page) {
  return page.evaluate(({ share }) => {
    const orbit = document.querySelector('[data-scene-layer] .k-scene-flat')
    const screen = document.querySelector('[data-screen]')
    if (!orbit || !screen) return ['no Orbit or no screen']
    const box = orbit.getBoundingClientRect()
    const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const radius = box.width * share
    const shown = screen.closest('[data-shell-scroller]')?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight }
    const covered: string[] = []
    for (const element of screen.querySelectorAll('*')) {
      if (element.childElementCount || !element.textContent.trim() || element.closest('.k-bar')) continue
      const range = document.createRange()
      range.selectNodeContents(element)
      for (const line of range.getClientRects()) {
        if (line.bottom <= shown.top || line.top >= shown.bottom) continue
        const x = Math.max(line.left, Math.min(center.x, line.right))
        const y = Math.max(line.top, Math.min(center.y, line.bottom))
        if (Math.hypot(center.x - x, center.y - y) < radius) covered.push(`"${element.textContent.trim().slice(0, 40)}" at ${Math.round(line.top)}`)
      }
    }
    return covered
  }, { share: ORBIT_MASCOT_PLANET_RADIUS / ORBIT_MASCOT_BOX_WIDTH })
}

const ROWS = { x: 180, y: 400 }

const middleOf = async (page: Page, selector: string) => {
  const box = (await page.locator(selector).first().boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

for (const language of ['pt-BR', 'en'] as const) {
  test.describe(`At 360 by 640 in ${language}`, () => {
    test.use({ viewport: { width: 360, height: 640 }, person: 'pro', language })

    for (const screen of PAGES) {
      test(`${screen.name}: Orbit leaves the bar that scrolls away for the create button, and comes back with it`, async ({ page }) => {
        expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
        await page.goto(screen.path)
        const orbit = page.locator('[data-scene-layer] .k-scene-flat')
        await expect(orbit).toBeVisible({ timeout: 15_000 })
        const lane = await middleOf(page, '[data-screen] [data-scene="lane"]')
        await expect.poll(async () => Math.abs((await middleOf(page, '[data-scene-layer] .k-scene-flat')).y - lane.y)).toBeLessThan(60)

        expect(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.k-scroll')), ROWS)).toBe(true)
        await page.mouse.move(ROWS.x, ROWS.y)
        await page.mouse.wheel(0, 400)
        await expect.poll(() => page.locator('[data-shell-scroller]').evaluate((main) => main.scrollTop)).toBeGreaterThan(200)
        await expect(page.locator('[data-screen] [data-scene="lane"]').first()).not.toBeInViewport()
        await page.waitForTimeout(3000)

        await expect(page.locator('html')).toHaveAttribute('data-orbit-seat', 'plus')
        const plus = await middleOf(page, '.k-plus')
        const seated = await middleOf(page, '[data-scene-layer] .k-scene-flat')
        expect(Math.abs(seated.x - plus.x), 'Orbit stands on the create button').toBeLessThan(40)
        expect(Math.abs(seated.y - plus.y), 'Orbit stands on the create button').toBeLessThan(40)
        expect(await wordsUnderOrbitAboveTheBar(page)).toEqual([])

        await page.mouse.wheel(0, -1000)
        await expect.poll(() => page.locator('[data-shell-scroller]').evaluate((main) => main.scrollTop)).toBe(0)
        await expect(page.locator('html')).not.toHaveAttribute('data-orbit-seat', 'plus')
        await expect.poll(async () => Math.abs((await middleOf(page, '[data-scene-layer] .k-scene-flat')).y - lane.y)).toBeLessThan(60)
      })
    }
  })
}
