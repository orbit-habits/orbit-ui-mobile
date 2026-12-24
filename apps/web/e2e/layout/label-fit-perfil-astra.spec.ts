import { createTranslator } from 'next-intl'
import { setLayoutFixtureSession } from './profile-session'
import { expect } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { profileSchema } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { expectSentenceFits } from './sentence-fit'
import { test } from './upgrade-fixtures'

for (const width of [320, 360, 384, 412]) {
  for (const [locale, words] of [['pt-BR', ptBR], ['en', en]] as const) {
    for (const hasProAccess of [false, true]) {
      test.describe(`Perfil Astra in ${locale} at ${width}px, Pro ${hasProAccess}`, () => {
        const profile = profileSchema.parse({
          ...profileFixture, language: locale, hasProAccess, isTrialActive: false,
          aiSummaryEnabled: true, proactiveAstraEnabled: true,
          aiMessagesUsed: 0, aiMessagesLimit: 15,
        })
        test.use({
          appLocale: locale, subscriptionState: hasProAccess ? 'stripe' : 'free',
          viewport: { width, height: 915 }, layoutProfile: profile,
        })
        test.beforeEach(async ({ context }) => {
          await setLayoutFixtureSession(context, [{ path: API.profile.get, body: profile }])
        })

        test('keeps the sentence of Orbit whole, with one word for each choice', async ({ page }) => {
          await page.goto('/profile/ai')
          const sentence = page.locator('[data-screen="sentence"] .k-say')
          await expect(sentence).toBeVisible()
          const t = createTranslator({ locale, messages: words })
          const labels = await sentence.locator('[data-sentence-word]').evaluateAll((elements) => elements.map((element) => element.textContent.trim()))
          expect(labels).toEqual([
            t(hasProAccess ? 'profile.orbit.proactiveOn' : 'profile.orbit.proactiveOff'), t(hasProAccess ? 'profile.orbit.summaryOn' : 'profile.orbit.summaryOff'),
            'Notion', t('profile.connections.googleCalendar'), t('profile.orbit.keysWord', { count: 0 }),
          ])
          await expectSentenceFits(page, 5)
        })
      })
    }
  }
}
