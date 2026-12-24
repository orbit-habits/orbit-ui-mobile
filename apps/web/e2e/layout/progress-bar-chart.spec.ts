import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema } from '@orbit/shared/types/gamification'
import { profileSchema } from '@orbit/shared/types/profile'
import { buildRetrospectiveRequestUrl } from '@orbit/shared/utils/retrospective'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { progressChartDays, progressChartZeroDayReadout } from '../../test-support/progress-chart-days'
import { test } from './layout-test'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutFixtureSession, setLayoutProfileSession } from './profile-session'

for (const width of [320, 412, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`Progress chart in ${locale} at ${width}`, () => {
      test.use({ viewport: { width, height: 900 } })
      test('keeps the sun inside the screen and the readouts of the first and last day inside it', async ({ page, context }) => {
        const words = locale === 'en' ? en : ptBR
        const profile = profileSchema.parse({ ...profileFixture, language: locale, hasProAccess: true, canViewGamification: true })
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        const retrospective = retrospectiveResponseSchema.parse({
          period: 'month', fromCache: false,
          narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
          metrics: createMockRetrospectiveMetrics({ completionSeries: { granularity: 'day', points: progressChartDays } }),
        })
        await context.route(`${LAYOUT_ORIGIN}${buildRetrospectiveRequestUrl('month', locale)}`, (route) => route.fulfill({ json: retrospective }))
        await page.goto('/progress')
        const group = page.getByRole('group', { name: words.progressScreen.window.chartLabel })
        const rays = group.getByRole('button')
        const readout = page.locator('[data-reading]')
        await expect(rays).toHaveCount(30)
        await page.evaluate(() => document.fonts.ready)
        const sun = await group.locator('.k-sun').evaluate((element) => {
          const box = element.getBoundingClientRect()
          return { left: box.left, right: box.right, width: box.width, height: box.height }
        })
        expect(sun.left).toBeGreaterThanOrEqual(0)
        expect(sun.right).toBeLessThanOrEqual(width + 0.1)
        expect(Math.abs(sun.width - sun.height)).toBeLessThanOrEqual(0.5)
        for (const index of [0, 29]) {
          await rays.nth(index).click()
          await expect(rays.nth(index)).toHaveAttribute('aria-pressed', 'true')
          await expect(readout).toHaveText(await rays.nth(index).getAttribute('aria-label') as string)
          await expect(async () => {
            const text = await readout.boundingBox()
            expect(text!.x).toBeGreaterThanOrEqual(0)
            expect(text!.x + text!.width).toBeLessThanOrEqual(width + 0.1)
          }).toPass()
        }
        await rays.nth(1).focus()
        await page.keyboard.press('Enter')
        await expect(rays.nth(1)).toHaveAttribute('aria-pressed', 'true')
        await expect(rays.nth(29)).toHaveAttribute('aria-pressed', 'false')
        await expect(readout).toContainText(progressChartZeroDayReadout[locale])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      })
    })
  }
}
