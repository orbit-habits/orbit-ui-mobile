import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { ReferralDrawer } from '@/components/referral/referral-drawer'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))

let tree: ReactTestRenderer
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  vi.unstubAllGlobals()
})

const dashboard = { code: 'ABC123', link: 'https://app.useorbit.org/r/ABC123', stats: { referralCode: 'ABC123', referralLink: 'https://app.useorbit.org/r/ABC123', successfulReferrals: 3, pendingReferrals: 1, maxReferrals: 10, rewardType: 'discount', discountPercent: 20 } }
const settle = () => renderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const words = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children)).join(' ')

it('says that the invitation did not load, and loads it with the retry', async () => {
  let answers = false
  vi.stubGlobal('fetch', () => Promise.resolve(answers ? Response.json(dashboard) : Response.json({ error: 'An unexpected error occurred.' }, { status: 500 })))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}><ReferralDrawer open onClose={() => {}} /></QueryClientProvider>) })

  await vi.waitFor(async () => { await settle(); expect(words()).toContain(en.referral.drawer.loadError) })
  expect(words()).not.toContain('An unexpected error occurred.')
  answers = true
  const retry = hosts().find((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel ?? renderedText(node.props.children)) === en.common.retry)!
  await renderer.act(() => { (retry.props.onPress as () => void)() })
  await vi.waitFor(async () => { await settle(); expect(words()).toContain('ABC123') })
  expect(words()).not.toContain(en.referral.drawer.loadError)
})
