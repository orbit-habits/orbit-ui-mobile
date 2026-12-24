import type { Locator, Page } from '@playwright/test'
import { expect, test, WORDS } from './support'

const INSETS = { top: 24, bottom: 34, left: 0, right: 0 }
const SCREENS = [
  { name: 'a tall phone', viewport: { width: 412, height: 915 } },
  { name: 'the smallest phone', viewport: { width: 360, height: 640 } },
] as const

const words = WORDS.en

async function controlsInUnsafeEdges(page: Page, dialog: Locator) {
  await expect(dialog).toBeVisible()
  const height = page.viewportSize()?.height ?? 0
  return dialog.evaluate((root, { insets, height }) => {
    const shown = [...root.querySelectorAll<HTMLElement>('a[href], button')]
      .map((control) => ({ control, box: control.getBoundingClientRect() }))
      .filter(({ control, box }) => box.width > 0 && box.height > 0 && control.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    const crossed = shown.flatMap(({ control, box }) => [
      box.top < insets.top ? `top ${box.top}` : null,
      box.bottom > height - insets.bottom ? `bottom ${box.bottom}` : null,
    ].filter((edge) => edge !== null).map((edge) => `"${control.getAttribute('aria-label') ?? control.textContent.trim()}" ${edge}`))
    return { seen: shown.length, crossed }
  }, { insets: INSETS, height })
}

async function expectClearOfNotch(page: Page, dialog: Locator) {
  // WHY: a moment fades in, so the flow reads its controls until the screen is still. https://playwright.dev/docs/test-assertions#expecttopass
  await expect(async () => {
    const { seen, crossed } = await controlsInUnsafeEdges(page, dialog)
    expect(seen).toBeGreaterThan(1)
    expect(crossed).toEqual([])
  }).toPass({ timeout: 10_000 })
}

for (const screen of SCREENS) {
  test.describe(`Full-screen prompts on ${screen.name} with a notch and a home indicator`, () => {
    test.use({ viewport: screen.viewport })

    test('keep Close and the answers out of the status bar and the home indicator', async ({ page }) => {
      test.setTimeout(180_000)
      const session = await page.context().newCDPSession(page)
      await session.send('Emulation.setSafeAreaInsetsOverride', { insets: INSETS })

      await page.goto('/')
      const calendarPrompt = page.locator('[data-prompt-moment]')
      await expect(calendarPrompt.getByRole('button', { name: words.common.close, exact: true })).toBeVisible({ timeout: 30_000 })
      await expectClearOfNotch(page, calendarPrompt)
      await calendarPrompt.getByRole('button', { name: words.common.close, exact: true }).click()
      await expect(calendarPrompt).toHaveCount(0)

      await page.goto('/profile')
      await page.getByRole('button', { name: words.referral.drawer.title, exact: true }).click()
      const invite = page.locator('[data-referral-drawer]')
      await expect(invite.getByRole('button', { name: words.referral.drawer.copyLink, exact: true })).toBeVisible({ timeout: 30_000 })
      await expectClearOfNotch(page, invite)
      await invite.getByRole('button', { name: words.common.close, exact: true }).click()
      await expect(invite).toHaveCount(0)

      await page.getByRole('button', { name: words.shareCard.entry, exact: true }).click()
      const share = page.locator('[data-share-card-sheet]')
      await expect(share.getByRole('button', { name: words.common.close, exact: true })).toBeVisible({ timeout: 30_000 })
      await expectClearOfNotch(page, share)
    })
  })
}
