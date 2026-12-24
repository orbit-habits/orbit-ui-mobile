import { expect, type Locator } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

async function expectRowCentres(surface: Locator, scale: number) {
  await expect(surface.locator('[data-slot="list-row-title"]')).toHaveCount(6)
  await expect(surface.locator('[data-slot="list-row-value"]')).toHaveCount(4)
  await expect(async () => {
    const rows = await surface.locator('[data-slot="list-row"]').evaluateAll((rows, scale) => rows.map((row) => {
      const label = row.querySelector<HTMLElement>('[data-slot="list-row-title"]')!
      const control = row.querySelector('[data-slot="switch-track"], [data-slot="list-row-value"]')!
      const title = label.getBoundingClientRect()
      const accessory = control.getBoundingClientRect()
      const lineHeight = parseFloat(getComputedStyle(label).lineHeight)
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT)
      const tops: number[] = []
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue
        const text = document.createRange()
        text.selectNodeContents(node)
        for (const rect of text.getClientRects()) {
          if (rect.width > 0 && rect.height > 0 && tops.every((top) => Math.abs(top - rect.top) > 2)) tops.push(rect.top)
        }
      }
      return { label: label.textContent, lines: tops.length, clipped: label.scrollHeight > label.clientHeight + 1,
        offset: scale > 1 && control.getAttribute('data-slot') === 'list-row-value' && accessory.top >= title.bottom ? 0 : title.top + Math.min(title.height, lineHeight) / 2 - accessory.top - accessory.height / 2 }
    }), scale)
    expect(Math.max(...rows.map((row) => Math.abs(row.offset)))).toBeLessThanOrEqual(1)
    for (const row of rows) {
      expect(Math.abs(row.offset), row.label!).toBeLessThanOrEqual(1)
      expect(row.clipped, row.label!).toBe(false)
      if (scale === 1) expect(row.lines, row.label!).toBe(1)
    }
  }).toPass({ timeout: 15_000 })
}

for (const width of [412, 1352]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    for (const mode of ['light', 'dark'] as const) {
      test.describe(`Inline preference centres at ${width}px in ${locale}, ${mode}`, () => {
        const profile = profileSchema.parse({ ...profileFixture, language: locale, themePreference: mode,
          timeZone: 'America/Sao_Paulo', weekStartDay: 1, uses24HourClock: true })
        test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: profile })

        test('centres default labels and aligns wrapped labels to their first line at 200% text', async ({ page, context }) => {
          await setLayoutProfileSession(context, profile)
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
          await page.goto('/profile/preferences')
          const surface = page.getByTestId('profile-settings-group-preferences')
          await page.evaluate(() => document.fonts.ready)
          await expectRowCentres(surface, 1)
          await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
          await expectRowCentres(surface, 2)
          await page.evaluate(() => { document.documentElement.style.fontSize = '' })
          await expectRowCentres(surface, 1)
        })
      })
    }
  }
}
