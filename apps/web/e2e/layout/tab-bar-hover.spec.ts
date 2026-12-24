import { expect, type Locator } from '@playwright/test'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { onLiveNode } from './on-live-node'

async function measureTab(tab: Locator) {
  return tab.evaluate((button) => {
    const probe = document.createElement('span')
    button.closest('nav')!.append(probe)
    const token = (name: string) => {
      probe.style.color = name
      return getComputedStyle(probe).color
    }
    const result = {
      buttonFill: getComputedStyle(button).backgroundColor,
      color: getComputedStyle(button).color,
      strong: token('var(--fg-1)'),
      quiet: token('var(--fg-3)'),
      dot: getComputedStyle(button, '::after').content === 'none' ? null : getComputedStyle(button, '::after').color,
      dotToken: token('var(--primary-soft)'),
      canvas: getComputedStyle(button.closest('nav')!).backgroundColor,
      hovered: button.matches(':hover'),
      pressed: button.matches(':active'),
    }
    probe.remove()
    return result
  })
}

for (const width of [412, 840]) {
  for (const mode of ['dark', 'light'] as const) {
    test.describe(`tab indicator hover at ${width}px in ${mode}`, () => {
      test.use({ appLocale: 'pt-BR', layoutProfile: { themePreference: mode }, viewport: { width, height: 915 } })
      test('paints no fill on hover or press, and only the color of the icon changes', async ({ page }) => {
        await page.goto('/profile')
        await expect(page.locator('html')).toHaveClass(new RegExp(`\\b${mode}\\b`))
        const navigation = page.getByRole('navigation', { name: ptBR.nav.mainNavigation, exact: true })
        for (const [name, active] of [[ptBR.nav.profile, true], [ptBR.nav.calendar, false]] as const) {
          const tab = navigation.getByRole('link', { name, exact: true })
          await expect(tab).toBeVisible()
          if (active) await expect(tab).toHaveAttribute('aria-current', 'page')
          else await expect(tab).not.toHaveAttribute('aria-current')
          await page.mouse.move(0, 0)
          const resting = await onLiveNode(tab, () => measureTab(tab))
          expect(resting.color).toBe(active ? resting.strong : resting.quiet)
          expect(resting.buttonFill).toBe('rgba(0, 0, 0, 0)')
          if (active) expect(resting.dot).toBe(resting.dotToken)
          else expect(resting.dot === null || resting.dot === 'rgba(0, 0, 0, 0)').toBe(true)
          const target = await tab.boundingBox()
          expect(target!.width).toBeGreaterThanOrEqual(48)
          expect(target!.height).toBeGreaterThanOrEqual(48)
          await tab.hover()
          await expect.poll(async () => (await measureTab(tab)).color).toBe(resting.strong)
          const hovered = await onLiveNode(tab, () => measureTab(tab))
          expect(hovered).toMatchObject({ buttonFill: 'rgba(0, 0, 0, 0)', color: resting.strong, hovered: true })
          expect(contrastOnSurface(hovered.color, [hovered.canvas])).toBeGreaterThanOrEqual(3)
          await page.mouse.down()
          try {
            const pressed = await onLiveNode(tab, () => measureTab(tab))
            expect(pressed).toMatchObject({ buttonFill: 'rgba(0, 0, 0, 0)', hovered: true, pressed: true })
          } finally {
            await page.mouse.move(0, 0)
            await page.mouse.up()
          }
        }
      })
    })
  }
}
