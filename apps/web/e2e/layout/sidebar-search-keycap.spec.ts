import { expect } from '@playwright/test'
import { test } from './layout-test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { LAYOUT_ORIGIN } from '../support/env'
import { setLayoutProfileSession } from './profile-session'

const platforms = [
  { name: 'default', hint: 'Ctrl K' },
  { name: 'macOS', hint: '⌘K', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
] as const

for (const width of [1100, 1352, 1440]) {
  for (const [locale, messages] of [['pt-BR', ptBR], ['en', en]] as const) {
    for (const platform of platforms) {
      for (const theme of ['dark', 'light'] as const) {
        test.describe(`Search keycaps at ${width}px in ${locale} on ${platform.name} in ${theme}`, () => {
          test.use({ viewport: { width, height: 900 }, ...('userAgent' in platform ? { userAgent: platform.userAgent } : {}) })

          test('mirrors the leading icon and shares palette footer geometry', async ({ page, context }) => {
            const profile = profileSchema.parse({ ...profileFixture, language: locale, themePreference: theme })
            await setLayoutProfileSession(context, profile)
            await context.addCookies([{ name: 'i18n_locale', value: locale, url: LAYOUT_ORIGIN }])
            await context.route(`${LAYOUT_ORIGIN}${API.profile.get}`, (route) => route.fulfill({ json: profile }))
            await page.goto('/search')
            const control = page.locator('[data-shell-sidebar] [data-shell-search]')
            await expect(control).toHaveAccessibleName(`${messages.nav.search}, ${platform.hint}`)
            await expect(page.locator('html')).toHaveCSS('color-scheme', theme)
            await page.evaluate(() => document.fonts.ready)
            const target = await control.boundingBox()
            expect(target!.width).toBeGreaterThanOrEqual(44)
            expect(target!.height).toBeGreaterThanOrEqual(44)
            const icon = await control.locator('svg').boundingBox()
            expect(icon!.x).toBeGreaterThanOrEqual(target!.x)
            expect(icon!.x + icon!.width).toBeLessThanOrEqual(target!.x + target!.width)
            await control.click()
            const palette = page.getByRole('dialog', { name: messages.command.title })
            await expect(palette).toBeVisible()
            await expect(palette.locator('kbd')).toHaveText(['↑↓', '↵', 'esc'])
            await expect(palette.locator('kbd[data-keycap]')).toHaveCount(3)
            const footer = await palette.locator('kbd').evaluateAll((keys) => keys.map((key) => {
              const style = getComputedStyle(key)
              return { height: key.getBoundingClientRect().height, padding: style.padding, radius: style.borderRadius,
                background: style.backgroundColor, shadow: style.boxShadow, font: style.fontFamily, size: style.fontSize, color: style.color }
            }))
            for (const keycap of footer) expect(keycap).toEqual(footer[0])
          })
        })
      }
    }
  }
}
