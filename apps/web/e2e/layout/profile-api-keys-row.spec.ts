import { setLayoutFixtureSession } from './profile-session'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { test } from './upgrade-fixtures'

const keysWord = {
  en: (count: number) => (count === 0 ? 'no API keys' : count === 1 ? '1 API key' : `${count} API keys`),
  'pt-BR': (count: number) => (count === 0 ? 'nenhuma chave de API' : count === 1 ? '1 chave de API' : `${count} chaves de API`),
}

for (const locale of ['en', 'pt-BR'] as const) {
  test.describe(`Profile API key word in ${locale}`, () => {
    test.use({ viewport: { width: 412, height: 915 }, appLocale: locale, subscriptionState: 'stripe' })

    for (const count of [0, 1, 3]) {
      test(`says the count of ${count} keys as one word of the sentence, inside the screen`, async ({ page, context }) => {
        const profile = profileSchema.parse({ ...profileFixture, language: locale, hasProAccess: true, activeApiKeyCount: count })
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await page.goto('/profile/ai')
        const word = page.locator('[data-screen="sentence"]').getByRole('button', { name: new RegExp(`: ${keysWord[locale](count)}$`) })
        await expect(word).toBeVisible()
        await expect(word).toHaveText(keysWord[locale](count))
        await page.evaluate(() => document.fonts.ready)
        const measured = await word.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const sentence = element.closest('[data-scene="sentence"]')!
          return {
            contained: box.left >= 0 && box.right <= innerWidth,
            noSideScroll: document.documentElement.scrollWidth <= innerWidth && sentence.scrollWidth <= sentence.clientWidth,
            target: box.height,
          }
        })
        expect(measured.contained).toBe(true)
        expect(measured.noSideScroll).toBe(true)
      })
    }
  })
}
