import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { expectSentenceFits } from './sentence-fit'
import { setLayoutProfileSession, setLayoutFixtureSession } from './profile-session'
import { test } from './upgrade-fixtures'

for (const width of [320, 360, 384, 412]) {
  for (const [locale, words] of [['en', en], ['pt-BR', ptBR]] as const) {
    test.describe(`${locale} Perfil preferences at ${width}px`, () => {
      const profile = profileSchema.parse({
        ...profileFixture, language: locale, timeZone: 'America/Sao_Paulo',
        weekStartDay: 1, uses24HourClock: true,
      })
      test.use({ appLocale: locale, viewport: { width, height: 915 }, layoutProfile: profile })

      test('keeps the sentence of preferences whole, with one word for each preference', async ({ page, context }) => {
        await setLayoutProfileSession(context, profile)
        await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        await page.goto('/profile/preferences')
        const sentence = page.locator('[data-screen="sentence"] .k-say')
        await expect(sentence).toBeVisible()
        const labels = await sentence.locator('[data-sentence-word]').evaluateAll((elements) => elements.map((element) => element.textContent.trim()))
        expect([words.profile.sentence.dark, words.profile.sentence.light]).toContain(labels[1])
        expect(labels.filter((_, index) => index !== 1)).toEqual([
          locale === 'pt-BR' ? 'português' : 'English', words.settings.clock.hour24,
          'São Paulo', words.profile.sentence.weekMonday, words.profile.sentence.generalOff, words.profile.sentence.motionOn,
        ])
        await expectSentenceFits(page, 7)
      })
    })
  }
}
