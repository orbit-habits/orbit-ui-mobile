import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import PrivacyScreen from '@/app/privacy'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'

const screen = vi.hoisted(() => ({ locale: 'en' }))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: i18n.getFixedT(screen.locale) }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }) }))

const TestRenderer = require('react-test-renderer')

function privacyText(platform: 'ios' | 'android', locale: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform })
  screen.locale = locale
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    tree = TestRenderer.create(<PrivacyScreen />)
  })
  const text = tree.root
    .findAll((node: { props: { children?: unknown } }) => typeof node.props.children === 'string')
    .map((node: { props: { children: string } }) => node.props.children)
    .join(' ')
  TestRenderer.act(() => tree.unmount())
  return text
}

describe('the privacy screen names only the payment processor of its own platform', () => {
  const original = Platform.OS
  beforeAll(async () => {
    useAuthStore.setState({ isAuthenticated: false })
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

  it.each([
    ['en', '1. Go to Profile, open Account, and select "Delete account"'],
    ['pt-BR', '1. Vá em Perfil, abra Conta e selecione "Apagar a conta"'],
  ])('names Profile, then Account, then Delete account in %s on iPhone and Android', (locale, step) => {
    expect(privacyText('ios', locale)).toContain(step)
    expect(privacyText('android', locale)).toContain(step)
  })
})
