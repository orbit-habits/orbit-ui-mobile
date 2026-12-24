import type { Page } from '@playwright/test'
import { expect, test } from './support'

const SCREENS = [
  { name: 'a tall phone', viewport: { width: 412, height: 915 }, insets: { top: 24, bottom: 34, left: 0, right: 0 } },
  { name: 'the smallest phone', viewport: { width: 360, height: 640 }, insets: { top: 24, bottom: 34, left: 0, right: 0 } },
  { name: 'a phone on its side', viewport: { width: 844, height: 390 }, insets: { top: 0, bottom: 21, left: 44, right: 44 } },
] as const

const CONTROLS = ['header.k-top :is(a[href], button)', '[data-shell-tab-bar] :is(a[href], button)', '.k-plus'] as const

type Insets = (typeof SCREENS)[number]['insets']

async function controlsInUnsafeEdges(page: Page, insets: Insets) {
  return page.evaluate(({ selectors, insets }) => {
    const width = document.documentElement.clientWidth
    const height = window.innerHeight
    const edgesOf = (box: DOMRect) => [
      box.top < insets.top ? `top ${box.top}` : null,
      box.bottom > height - insets.bottom ? `bottom ${box.bottom}` : null,
      box.left < insets.left ? `left ${box.left}` : null,
      box.right > width - insets.right ? `right ${box.right}` : null,
    ].filter((edge) => edge !== null)
    const shown = selectors.flatMap((selector) => [...document.querySelectorAll(selector)].map((control) => ({ selector, control, box: control.getBoundingClientRect() })))
      .filter(({ control, box }) => box.width > 0 && box.height > 0 && control.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    const crossed = shown.flatMap(({ selector, control, box }) =>
      edgesOf(box).map((edge) => `${selector} "${control.getAttribute('aria-label') ?? control.textContent.trim()}" ${edge}`))
    return { seen: shown.length, crossed }
  }, { selectors: CONTROLS, insets })
}

for (const screen of SCREENS) {
  test.describe(`Today on ${screen.name} with a notch`, () => {
    test.use({ viewport: screen.viewport })

    test('keeps the top line, the tab bar and the create button out of the unsafe edges while the day loads and after', async ({ page }) => {
      expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
      expect((await page.request.post('/api/habits', { data: { title: 'Walk', frequencyUnit: 'Day', frequencyQuantity: 1 } })).ok()).toBe(true)
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: screen.insets })
      await page.goto('/')
      await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/)
      await expect(page.locator('[data-shell-tab-bar]')).toBeVisible()
      await expect(page.locator('header.k-top :is(a[href], button)').first()).toBeVisible()

      // WHY: the main suite failed once on a control that sat under the notch for a moment while Today settled, so the flow reads the screen again and again until the day is still. https://github.com/orbit-habits/orbit-ui-mobile/actions/runs/51553032608
      const settledAt = Date.now() + 4000
      let samples = 0
      while (Date.now() < settledAt) {
        const { seen, crossed } = await controlsInUnsafeEdges(page, screen.insets)
        expect(crossed, `controls in the unsafe edges after ${samples} reads`).toEqual([])
        expect(seen).toBeGreaterThan(0)
        samples += 1
      }
      await expect(page.getByText('Walk', { exact: true }).first()).toBeVisible()
      const { crossed } = await controlsInUnsafeEdges(page, screen.insets)
      expect(crossed).toEqual([])
    })
  })
}
