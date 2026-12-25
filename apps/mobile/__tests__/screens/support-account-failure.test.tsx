import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactTestRenderer } from 'react-test-renderer'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import SupportScreen from '@/app/support'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), usePathname: () => '/support', useRouter: () => ({ push: vi.fn(), back: vi.fn(), canGoBack: () => true }) }))
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: () => Promise.resolve(null), setItem: () => Promise.resolve(), removeItem: () => Promise.resolve() } }))

let tree: ReactTestRenderer
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  vi.unstubAllGlobals()
})

const settle = () => renderer.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const words = () => hosts().filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children)).join(' ')

it('says that the email did not come, and the retry reads the account again', async () => {
  let answers = false
  vi.stubGlobal('fetch', () => Promise.resolve(answers ? Response.json(createMockProfile({ email: 'alex@example.com' })) : Response.json({ error: 'An unexpected error occurred.' }, { status: 500 })))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await renderer.act(() => { tree = renderer.create(<QueryClientProvider client={client}><SupportScreen /></QueryClientProvider>) })

  await vi.waitFor(async () => { await settle(); expect(words()).toContain(en.profile.support.accountError) })
  answers = true
  const retry = hosts().find((node) => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === en.common.retry)!
  await renderer.act(() => { (retry.props.onPress as () => void)() })
  await vi.waitFor(async () => { await settle(); expect(words()).toContain(en.profile.support.emailLockedReason) })
  expect(words()).not.toContain(en.profile.support.accountError)
})
