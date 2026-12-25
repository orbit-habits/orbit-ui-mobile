import { expect } from '@playwright/test'
import { test } from './layout-test'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap } from '@orbit/shared/__tests__/factories'
import { recapResponseSchema } from '@orbit/shared/types/gamification'
import { profileSchema } from '@orbit/shared/types/profile'
import { buildRecapRequestUrl, buildWrappedSlides } from '@orbit/shared/utils'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession } from './profile-session'

const recap = recapResponseSchema.parse(createMockRecap())
const finalSlideIndex = buildWrappedSlides(recap).length - 1

for (const [locale, messages] of [['en', en], ['pt-BR', ptBr]] as const) {
  for (const [width, height] of [[320, 640], [360, 640], [412, 700], [640, 900], [1440, 900]] as const) {
    test.describe(`${locale} Wrapped at ${width} by ${height}`, () => {
      test.use({ viewport: { width, height } })

      test('keeps every control of the cover and of the story in view, with no sideways overflow', async ({ page, context }) => {
        await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
        const profile = profileSchema.parse({ ...profileFixture, language: locale })
        await setLayoutProfileSession(context, profile)
        await context.addInitScript(() => {
          Object.defineProperties(navigator, {
            share: { configurable: true, value: async () => undefined },
            canShare: { configurable: true, value: () => true },
          })
        })
        await context.route(`${LAYOUT_ORIGIN}${buildRecapRequestUrl('week')}`,
          (route) => route.fulfill({ json: recap }))

        await page.goto('/wrapped')
        await page.evaluate(() => document.fonts.ready)
        const periods = page.getByRole('radiogroup', { name: messages.wrapped.periodGroup }).getByRole('radio')
        await expect(periods).toHaveCount(3)
        await expect(periods.and(page.locator('[aria-checked="true"]'))).toHaveCount(1)
        for (const radio of await periods.all()) {
          const box = await radio.boundingBox()
          expect(box!.height).toBeGreaterThanOrEqual(44)
          expect(box!.x).toBeGreaterThanOrEqual(0)
          expect(box!.x + box!.width).toBeLessThanOrEqual(width)
        }
        const start = page.getByRole('button', { name: messages.wrapped.start, exact: true })
        await expect(start).toBeInViewport()

        await start.click()
        const player = page.getByRole('dialog', { name: messages.wrapped.title })
        await expect(player.getByRole('progressbar')).toBeVisible()
        for (const id of ['wrapped-previous-zone', 'wrapped-next-zone']) {
          await expect(page.getByTestId(id)).toHaveAttribute('tabindex', '-1')
        }
        const close = player.getByRole('button', { name: messages.wrapped.close }).first()
        await expect(close).toBeInViewport()
        for (let index = 0; index < finalSlideIndex; index += 1) {
          await page.getByTestId('wrapped-next-zone').click()
        }
        await expect(page.getByTestId('wrapped-slide-share')).toBeAttached()
        await page.evaluate(() => document.fonts.ready)
        for (const name of [messages.shareCard.share, messages.shareCard.download]) {
          await expect(player.getByRole('button', { name, exact: true })).toBeInViewport()
        }
        const back = player.getByRole('button', { name: messages.wrapped.previous, exact: true })
        await expect(back).toHaveCount(1)
        await expect(back).toBeInViewport({ ratio: 0.99 })
        const backBox = (await back.boundingBox())!
        expect(Math.min(backBox.width, backBox.height)).toBeGreaterThanOrEqual(44)
        await expect(close).toBeInViewport()

        const documentWidth = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))
        expect(documentWidth, `document width at ${width}px`).toBeLessThanOrEqual(width)
        const clipped = await player.getByRole('button').evaluateAll((buttons) => buttons.filter((button) => !button.closest('.sr-only')).filter((button) => {
          const bounds = button.getBoundingClientRect()
          return bounds.width > 0 && (bounds.left < -0.5 || bounds.right > innerWidth + 0.5 || bounds.bottom > innerHeight + 0.5)
        }).map((button) => button.textContent.trim() || button.getAttribute('aria-label')))
        expect(clipped, `controls stay inside the window at ${width}px`).toEqual([])
        await back.click()
        await expect(page.getByTestId('wrapped-slide-share')).toHaveCount(0)
      })
    })
  }
}
