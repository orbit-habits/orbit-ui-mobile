import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { completeInstallOnboarding } from './install-onboarding'

function screenMargin(width: number) {
  return width >= 1024 ? 40 : 26
}

async function assertStartEdge(body: Locator, width: number) {
  await expect(body).toBeVisible()
  // WHY: #1570 measures the child inset from the shell column; the margin is 26, or 40 at 1024 and wider. https://github.com/thomasluizon/orbit-tickets/issues/1570
  await expect.poll(() => body.evaluate((element, margin) => {
    if (!element.isConnected) return Infinity
    const bounds = element.getBoundingClientRect()
    const column = element.closest('[data-shell-column]')!.getBoundingClientRect()
    if (!bounds.width || !column.width) return Infinity
    return Math.abs(bounds.left - column.left - margin)
  }, screenMargin(width))).toBeLessThanOrEqual(0.5)
}

async function assertContentWidth(body: Locator, viewportWidth: number) {
  const fit = await body.evaluate((element, margin) => {
    const column = element.closest('[data-shell-column]')!.getBoundingClientRect()
    const scroller = element.closest<HTMLElement>('[data-shell-scroller]')!
    const gutter = scroller.offsetWidth - scroller.clientWidth
    const bounds = element.getBoundingClientRect()
    return { room: column.right - gutter - margin - bounds.right, width: bounds.width, full: column.width - 2 * margin - gutter }
  }, screenMargin(viewportWidth))
  expect(fit.room).toBeGreaterThanOrEqual(-0.5)
  if (viewportWidth < 1024) expect(fit.width).toBeCloseTo(fit.full, 0)
  else expect(fit.width).toBeGreaterThanOrEqual(280)
}

for (const locale of ['en', 'pt-BR'] as const) {
  for (const subscriptionState of ['free', 'lapsed', 'stripe'] as const) {
    test.describe(`${subscriptionState} sub-screen edges in ${locale}`, () => {
      test.use({ appLocale: locale, subscriptionState })
      for (const width of [412, 840, 1100, 1200, 1352, 1600]) {
        test(`aligns About, Support and upgrade at ${width}px`, async ({ page }) => {
          const words = locale === 'en' ? en : ptBR
          await page.setViewportSize({ width, height: 915 })
          await completeInstallOnboarding(page)

          await page.goto('/about')
          const content = page.getByTestId('about-content')
          await expect(content).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertStartEdge(content, width)
          await assertContentWidth(content, width)
          await assertContentWidth(page.getByTestId('about-destinations'), width)

          await page.goto('/support')
          const subjects = page.getByRole('radiogroup', { name: words.profile.support.subject, exact: true })
          const control = subjects.getByRole('radio').first()
          await expect(control).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertContentWidth(subjects, width)
          const bounds = (await control.boundingBox())!
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)

          await page.goto('/upgrade')
          const upgrade = page.locator('[data-upgrade-screen]')
          await expect(upgrade).toHaveAttribute('data-state', subscriptionState)
          await expect(upgrade).toHaveAttribute('aria-busy', 'false')
          const title = upgrade.getByRole('heading', { level: 1 })
          await expect(title).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertStartEdge(title, width)
          await assertContentWidth(title, width)
        })
      }
    })
  }
}
