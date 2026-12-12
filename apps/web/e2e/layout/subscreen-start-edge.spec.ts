import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { test } from './upgrade-fixtures'
import { completeInstallOnboarding } from './install-onboarding'

test.use({ guidedFlows: true })

async function assertStartEdge(body: Locator, back: Locator) {
  await expect(body).toBeVisible()
  await expect(back).toBeVisible()
  // WHY: #1570 measures the existing child inset from a frame centred in the usable scroller. https://github.com/thomasluizon/orbit-tickets/issues/1570
  await expect.poll(() => body.evaluate((element) => {
    if (!element.isConnected) return Infinity
    const bodyBounds = element.getBoundingClientRect()
    const frame = element.closest('.orbit-content-frame, .mx-auto')!.getBoundingClientRect()
    const scroller = element.closest<HTMLElement>('[data-shell-scroller]')!
    if (!bodyBounds.width || !frame.width) return Infinity
    const left = scroller.getBoundingClientRect().left
    const before = frame.left - left
    const after = left + scroller.clientWidth - frame.right
    return Math.max(Math.abs(before - after), Math.abs(bodyBounds.left - frame.left - 16))
  })).toBeLessThanOrEqual(0.5)
}

async function assertCap(box: Locator, maximum: number) {
  const width = await box.evaluate((element) => element.getBoundingClientRect().width)
  expect(width).toBeLessThanOrEqual(maximum)
}

async function assertContentWidth(body: Locator, back: Locator, viewportWidth: number, cap: number) {
  const columnWidth = await back.evaluate((element) => element.closest('header')!.getBoundingClientRect().width)
  const expected = viewportWidth < 1024 ? columnWidth - 32 : Math.min(columnWidth - 32, cap)
  const width = await body.evaluate((element) => element.getBoundingClientRect().width)
  expect(width).toBeCloseTo(expected, 0)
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
          const back = page.getByRole('button', { name: words.common.backToProfile })

          await page.goto('/about')
          const identity = page.getByTestId('about-identity')
          await expect(identity).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertStartEdge(identity, back)
          await assertContentWidth(identity, back, width, 620)
          await assertContentWidth(page.getByTestId('about-facts'), back, width, 620)

          await page.goto('/support')
          const subjects = page.locator('[data-question-flow]').getByRole('group', { name: words.profile.support.subject, exact: true })
          const control = subjects.getByRole('button').first()
          await expect(control).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertCap(subjects, 592)
          const bounds = (await control.boundingBox())!
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)

          await page.goto('/upgrade')
          const upgrade = page.locator('[data-upgrade-screen]')
          await expect(upgrade).toHaveAttribute('data-state', subscriptionState)
          await expect(upgrade).toHaveAttribute('aria-busy', 'false')
          if (subscriptionState === 'free') {
            const question = upgrade.getByRole('heading', { level: 1, name: words.upgrade.question, exact: true })
            await expect(question).toBeVisible()
            await page.evaluate(() => document.fonts.ready)
            const [frame, text] = await Promise.all([upgrade.boundingBox(), question.boundingBox()])
            expect(Math.abs(text!.x + text!.width / 2 - (frame!.x + frame!.width / 2))).toBeLessThanOrEqual(1)
            expect(text!.width).toBeLessThanOrEqual(592)
            return
          }
          const body = upgrade.locator('section').first()
          await expect(body).toBeVisible()
          await page.evaluate(() => document.fonts.ready)
          await assertStartEdge(body, back)
          await assertContentWidth(body, back, width, 560)
        })
      }
    })
  }
}
