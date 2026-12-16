import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Platform } from 'react-native'
import { PricingSection } from '@/components/upgrade/pricing-section'
import { i18n } from '@/lib/i18n'
import { createTokensV2 } from '@/lib/theme'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

const TestRenderer = require('react-test-renderer')

const offer = (displayPrice: string) => ({ displayPrice, price: 10, currency: 'BRL' })
const plans = { monthly: { unitAmount: 1000, currency: 'brl' }, yearly: { unitAmount: 8000, currency: 'brl' }, savingsPercent: 30, currency: 'brl' }
const noop = () => {}

function paywallText(platform: 'ios' | 'android', locale: string) {
  Object.defineProperty(Platform, 'OS', { configurable: true, value: platform })
  let tree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => {
    tree = TestRenderer.create(
      <PricingSection
        profile={null} plans={plans as never}
        isLoadingPlans={false} isPlansError={false} isOnline trialDaysLeft={null}
        selectedInterval="yearly" onSelectInterval={noop} onStayFree={noop}
        monthlyOffer={offer('R$ 10') as never} yearlyOffer={offer('R$ 80') as never}
        checkoutLoading={null} checkoutError="" checkoutDisabled={false} onCheckout={noop}
        isRestoring={false} onRestore={noop} onRetryPlans={noop}
        t={i18n.getFixedT(locale)} tokens={createTokensV2('orange', 'dark')}
      />,
    )
  })
  const text = tree.root
    .findAll((node: { props: { children?: unknown } }) => typeof node.props.children === 'string')
    .map((node: { props: { children: string } }) => node.props.children)
    .join(' ')
  TestRenderer.act(() => tree.unmount())
  return text
}

describe('the paywall names only the payment provider of its own platform', () => {
  const original = Platform.OS
  beforeAll(async () => {
    await i18n.loadLanguages(['en', 'pt-BR'])
  })
  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original })
  })

  it.each([
    ['en', 'Manage or cancel it in Google Play under Subscriptions.'],
    ['pt-BR', 'Gerencie ou cancele no Google Play, em Assinaturas.'],
  ])('names Google Play and no portal on Android in %s', (locale, cancelText) => {
    const text = paywallText('android', locale)
    expect(text).toContain(cancelText)
    expect(text).not.toMatch(/portal|Stripe|App Store|Apple/i)
  })

  it.each(['en', 'pt-BR'])('names Apple and no other provider on iPhone in %s', (locale) => {
    const text = paywallText('ios', locale)
    expect(text).toContain('Apple')
    expect(text).not.toMatch(/portal|Stripe|Google Play/i)
  })
})
