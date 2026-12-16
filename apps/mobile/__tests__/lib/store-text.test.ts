import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getStoreName } from '@orbit/shared/utils/store-name'
import { i18n } from '@/lib/i18n'

const STORES = { ios: 'appStore', android: 'googlePlay', web: 'web' } as const
const TEXT_KEYS = [
  ['terms.subscription.intro', {}],
  ['reviewMoment.streakBody', { count: 7 }],
  ['reviewMoment.levelBody', { level: 5 }],
] as const

const renderText = (key: string, options: Record<string, unknown>, platform: keyof typeof STORES) =>
  i18n.t(key, { ...options, store: getStoreName(platform) })

describe('store names in the subscription terms and the rating prompt', () => {
  const language = i18n.language
  beforeAll(async () => {
    await i18n.loadLanguages(['en', 'pt-BR'])
  })
  afterAll(async () => {
    await i18n.changeLanguage(language)
  })

  it.each(['en', 'pt-BR'])('names the App Store and never Google Play or Stripe on iPhone in %s', async (locale) => {
    await i18n.changeLanguage(locale)
    for (const [key, options] of TEXT_KEYS) {
      const text = renderText(key, options, 'ios')
      expect(text, key).toContain('App Store')
      expect(text, key).not.toMatch(/Google Play|Stripe/)
    }
  })

  it.each(['en', 'pt-BR'])('names Google Play and never the App Store or Stripe on Android in %s', async (locale) => {
    await i18n.changeLanguage(locale)
    for (const [key, options] of TEXT_KEYS) {
      const text = renderText(key, options, 'android')
      expect(text, key).toContain('Google Play')
      expect(text, key).not.toMatch(/App Store|Stripe/)
    }
  })

  it.each(['en', 'pt-BR'])('names the provider of every platform in the subscription terms of the web in %s', async (locale) => {
    await i18n.changeLanguage(locale)
    const text = renderText('terms.subscription.intro', {}, 'web')
    for (const provider of ['Stripe', 'Google Play', 'App Store']) expect(text).toContain(provider)
  })
})
