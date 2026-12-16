import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import PrivacyScreen from '@/app/privacy'
import { i18n } from '@/lib/i18n'

const screen = vi.hoisted(() => ({ locale: 'en', text: '' }))

vi.mock('@/components/legal-document-layout', () => ({
  LegalDocumentLayout: (props: Record<string, unknown>) => {
    screen.text = JSON.stringify(props)
    return null
  },
}))
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: i18n.getFixedT(screen.locale) }),
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => false }))

const TestRenderer = require('react-test-renderer')

function privacyText(platform: 'ios' | 'android', locale: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform })
  screen.locale = locale
  TestRenderer.act(() => {
    TestRenderer.create(<PrivacyScreen />)
  })
  return screen.text
}

describe('the privacy screen names only the payment processor of its own platform', () => {
  const original = Platform.OS
  beforeAll(async () => {
    await i18n.loadLanguages(['en', 'pt-BR'])
  })
  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original })
  })

  it.each([
    ['en', 'handled entirely by Apple'],
    ['pt-BR', 'tratadas inteiramente pela Apple'],
  ])('names Apple and neither Stripe nor Google Play on iPhone in %s', (locale, processor) => {
    const text = privacyText('ios', locale)
    expect(text).toContain(processor)
    expect(text).not.toMatch(/Stripe|Google Play/)
  })

  it.each([
    ['en', 'handled entirely by Google Play'],
    ['pt-BR', 'tratadas inteiramente pelo Google Play'],
  ])('names Google Play and no Stripe on Android in %s', (locale, processor) => {
    const text = privacyText('android', locale)
    expect(text).toContain(processor)
    expect(text).not.toMatch(/Stripe/)
  })
})
