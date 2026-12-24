import { expect, type Locator } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { expectLabelsFit, markRequiredLabels } from './label-fit-contract'
import { expectInteractionFill } from './label-interaction-fill'
import { test } from './upgrade-fixtures'

async function expectPeriodFillsColumn(control: Locator) {
  await expect(control.getByRole('radio')).toHaveCount(2)
  const geometry = await control.evaluate((group) => {
    const bounds = group.getBoundingClientRect()
    const segments = [...group.querySelectorAll('[role="radio"]')].map((segment) => {
      const box = segment.getBoundingClientRect()
      return { top: box.top, left: box.left, right: box.right, width: box.width, height: box.height }
    })
    return { left: bounds.left, right: bounds.right, segments }
  })
  const [first, second] = geometry.segments as [typeof geometry.segments[number], typeof geometry.segments[number]]
  expect(first.left).toBeCloseTo(geometry.left, 0)
  expect(second.right).toBeCloseTo(geometry.right, 0)
  expect(first.top).toBeCloseTo(second.top, 0)
  expect(first.width).toBeCloseTo(second.width, 0)
  for (const segment of geometry.segments) expect(segment.height).toBeGreaterThanOrEqual(48)
  await control.getByRole('radio').evaluateAll((elements) => { for (const element of elements) element.setAttribute('data-layout-wraps', '') })
  await markRequiredLabels(control.getByRole('radio'))
  await expectLabelsFit(control.page(), control)
}

for (const width of [320, 360, 384, 412]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    for (const subscriptionState of ['free', 'trial'] as const) {
      test.describe(`Orbit Pro ${locale} ${subscriptionState} at ${width}px`, () => {
        test.use({ appLocale: locale, subscriptionState, viewport: { width, height: 915 } })

        test('keeps the heading and period segments whole', async ({ page }) => {
          await page.goto('/upgrade')
          const screen = page.locator('[data-upgrade-screen]')
          await expect(screen.locator('[data-tier-reservation]')).toHaveCount(0)
          await expect(screen.locator('[data-tier]')).toHaveCount(2)
          await expect(screen.locator('[data-tier="yearly"]')).toBeVisible()
          await expect(screen.locator('[data-tier="monthly"]')).toBeVisible()
          await expect(screen.getByRole('progressbar')).toHaveCount(0)
          await page.evaluate(() => document.fonts.ready)
          await screen.getByRole('heading', { level: 1 }).evaluate((element) => element.setAttribute('data-layout-wraps', ''))
          await screen.getByRole('radio').evaluateAll((elements) => { for (const element of elements) element.setAttribute('data-layout-wraps', '') })
          await markRequiredLabels(screen.getByRole('heading', { level: 1 }))
          await expectLabelsFit(page, screen)
          const control = screen.getByRole('radiogroup', { name: words.upgrade.question, exact: true })
          await expectPeriodFillsColumn(control)
          const monthly = control.locator('[data-tier="monthly"]')
          await expectInteractionFill(monthly)
          await monthly.click()
          await expect(monthly).toHaveAttribute('aria-checked', 'true')
          await expectPeriodFillsColumn(control)
        })
      })
    }
  }
}
