import { afterEach, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import TermsScreen from '@/app/terms'

const layout = vi.hoisted(() => ({ sections: [] as { id: string; paragraphs: string[] }[] }))

vi.mock('@/components/legal-document-layout', () => ({
  LegalDocumentLayout: (props: { sections: { id: string; paragraphs: string[] }[] }) => {
    layout.sections = props.sections
    return null
  },
}))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/stores/auth-store', () => ({ useAuthStore: () => false }))

const TestRenderer = require('react-test-renderer')

const subscriptionIntro = async (platform: 'ios' | 'android') => {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform })
  await TestRenderer.act(async () => {
    TestRenderer.create(<TermsScreen />)
  })
  return layout.sections.find((section) => section.id === 'subscription')?.paragraphs[0] ?? ''
}

describe('the in-app terms pass the store of the platform to the subscription text (the text itself is checked in store-text.test.ts)', () => {
  const original = Platform.OS
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original })
  })

  it('passes the App Store on iPhone', async () => {
    const intro = await subscriptionIntro('ios')
    expect(intro).toBe('terms.subscription.intro:{"store":"appStore"}')
  })

  it('passes Google Play on Android', async () => {
    const intro = await subscriptionIntro('android')
    expect(intro).toBe('terms.subscription.intro:{"store":"googlePlay"}')
  })
})
