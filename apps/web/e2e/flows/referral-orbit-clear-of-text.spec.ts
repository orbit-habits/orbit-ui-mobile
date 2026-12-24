import type { Page } from '@playwright/test'
import { ORBIT_MASCOT_BOX_WIDTH, ORBIT_MASCOT_PLANET_RADIUS } from '@orbit/shared/contracts/brand'
import { expect, test, WORDS } from './support'

const SCREENS = [
  { name: 'with no notch', insets: null },
  { name: 'with a notch', insets: { top: 24, bottom: 34, left: 0, right: 0 } },
] as const

async function coveredLines(page: Page) {
  return page.evaluate(({ share }) => {
    const orbit = document.querySelector('[data-scene-layer] .k-scene-flat')
    const dialog = document.querySelector('[data-referral-drawer]')
    if (!orbit || !dialog) return ['no Orbit or no screen']
    const box = orbit.getBoundingClientRect()
    const center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const radius = box.width * share
    const words = [...dialog.querySelectorAll('.k-ask *, .k-told .k-body *')].filter((element) => element.childElementCount === 0 && element.textContent.trim())
    const covered: string[] = []
    for (const element of words) {
      const range = document.createRange()
      range.selectNodeContents(element)
      for (const line of range.getClientRects()) {
        const x = Math.max(line.left, Math.min(center.x, line.right))
        const y = Math.max(line.top, Math.min(center.y, line.bottom))
        if (Math.hypot(center.x - x, center.y - y) < radius) covered.push(`"${element.textContent.trim().slice(0, 40)}" at ${Math.round(line.top)}`)
      }
    }
    return covered
  }, { share: ORBIT_MASCOT_PLANET_RADIUS / ORBIT_MASCOT_BOX_WIDTH })
}

for (const language of ['en', 'pt-BR'] as const) {
  for (const screen of SCREENS) {
    test.describe(`Invite friends at 360 by 640 in ${language} ${screen.name}`, () => {
      test.use({ viewport: { width: 360, height: 640 }, language })

      test('Orbit stands clear of the title and the text', async ({ page }) => {
        const words = WORDS[language]
        expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
        if (screen.insets) {
          const session = await page.context().newCDPSession(page)
          await session.send('Emulation.setSafeAreaInsetsOverride', { insets: screen.insets })
        }
        await page.goto('/profile')
        await page.getByRole('button', { name: words.referral.drawer.title, exact: true }).click()
        const dialog = page.getByRole('dialog', { name: words.referral.drawer.title })
        await expect(dialog.getByRole('heading', { name: words.pro.invite.title.replace('|', ' ') })).toBeVisible()
        await expect(dialog.getByRole('button', { name: words.referral.drawer.copyLink, exact: true })).toBeVisible()
        await expect(page.locator('[data-scene-layer] .k-scene-flat')).toBeVisible({ timeout: 15_000 })
        await page.waitForTimeout(500)
        expect(await coveredLines(page)).toEqual([])
      })
    })
  }
}
