import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { plainTitle } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingActionsProvider, type OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { OverlayHost } from '@/components/ui/overlay-host'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-router', () => ({ useRouter: () => ({ navigate: vi.fn(), replace: vi.fn() }) }))
vi.mock('@expo/app-integrity', () => ({
  prepareIntegrityTokenProviderAsync: () => Promise.resolve(),
  requestIntegrityCheckAsync: () => Promise.resolve('integrity-proof'),
}))
vi.mock('expo-crypto', () => ({ CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, CryptoEncoding: { BASE64: 'base64' }, digestStringAsync: () => Promise.resolve('request-hash') }))

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode; unmount(): void }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<unknown>): Promise<void> } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flow = en.onboarding.flow
const water = flow.what.starters.water
const trees: TestTree[] = []
const answer = (emoji: string) => ({ emoji, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const heading = (tree: TestTree) => {
  const node = hosts(tree).filter((host) => host.props.accessibilityRole === 'header' && (typeof host.props.accessibilityLabel === 'string' || host.type === 'View')).at(-1)
  return node ? (typeof node.props.accessibilityLabel === 'string' ? node.props.accessibilityLabel : node.findAll((inner) => inner.type === 'Text' && !inner.findAll((deeper) => deeper !== inner && deeper.type === 'Text').length).map(textOf).join(' ')) : undefined
}
const emojiOf = (tree: TestTree) => {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === en.habits.form.emojiOpenPicker)
  return button ? textOf(button) : undefined
}
const tick = () => TestRenderer.act(() => new Promise((resolve) => setTimeout(resolve, 0)))

async function press(tree: TestTree, label: string) {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === label || textOf(node) === label))
  if (!button) throw new Error(`no button ${label}`)
  await TestRenderer.act(async () => { (button.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
}

async function settle(until: () => boolean) {
  for (let turn = 0; turn < 50 && !until(); turn += 1) await tick()
}

function holdTransport() {
  const held: { title: string; release: (value: unknown) => void }[] = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname
    if (path === API.onboarding.challenge) return Promise.resolve(Response.json({ challenge: 'server-challenge', expiresAtUtc: '2099-01-01T00:00:00Z' }))
    if (path === API.onboarding.install) return Promise.resolve(Response.json({ installId: 'signed-install', expiresAtUtc: '2099-01-01T00:00:00Z' }))
    if (path !== API.onboarding.suggestSetup) return Promise.reject(new Error(`Unexpected request: ${path}`))
    const { title } = JSON.parse(init?.body as string) as { title: string }
    return new Promise<Response>((resolve) => { held.push({ title, release: (value) => resolve(Response.json(value)) }) })
  })
  const requests = (title: string) => held.filter((request) => request.title === title)
  return {
    count: (title: string) => requests(title).length,
    async release(title: string, value: unknown) {
      requests(title)[0]!.release(value)
      await tick()
    },
  }
}

async function renderFlow(): Promise<TestTree> {
  const actions: OnboardingActions = {
    createHabit: vi.fn(), updateHabit: vi.fn(), createHabitsBulk: vi.fn(), logHabit: vi.fn(), createGoal: vi.fn(),
    setWeekStartDay: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: vi.fn(), finishOnboarding: vi.fn(),
  }
  let tree!: TestTree
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PushNotificationsProvider>
          <OverlayHost><OnboardingActionsProvider actions={actions} isLive={false}><OnboardingFlow /></OnboardingActionsProvider></OverlayHost>
        </PushNotificationsProvider>
      </QueryClientProvider>,
    )
    await Promise.resolve()
  })
  trees.push(tree)
  return tree
}

async function expectSummaryEmoji(tree: TestTree, value: string) {
  await settle(() => heading(tree)?.includes(flow.sentence.want) === true)
  expect(heading(tree)).toContain(flow.sentence.want)
  for (let step = 0; step < 4 && emojiOf(tree) === undefined; step += 1) await press(tree, flow.continue)
  await settle(() => emojiOf(tree) === value)
  expect(emojiOf(tree)).toBe(value)
}

beforeEach(() => {
  vi.stubEnv('EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT_NUMBER', '123456')
  useOnboardingDraftStore.setState({ introSeen: true, habits: [] })
})
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() })
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('gives a starter tapped while the signed-out read of the first phrase is open its own proposal', async () => {
  const transport = holdTransport()
  const tree = await renderFlow()
  const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === plainTitle(flow.guided.what.question))!
  await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)('Walk') })
  await press(tree, flow.continue)
  await settle(() => transport.count('Walk') === 1)
  expect(transport.count('Walk')).toBe(1)
  await press(tree, flow.back)
  await press(tree, flow.what.starterLabels.water)
  await settle(() => transport.count(water) === 1)
  expect(transport.count(water)).toBe(1)
  await transport.release('Walk', answer('🚶'))
  await transport.release(water, answer('💧'))
  await expectSummaryEmoji(tree, '💧')
})

it('keeps the open read when the same starter is tapped again', async () => {
  const transport = holdTransport()
  const tree = await renderFlow()
  await press(tree, flow.what.starterLabels.water)
  await settle(() => transport.count(water) === 1)
  expect(transport.count(water)).toBe(1)
  await press(tree, flow.back)
  await press(tree, flow.what.starterLabels.water)
  await transport.release(water, answer('💧'))
  await expectSummaryEmoji(tree, '💧')
  expect(transport.count(water)).toBe(1)
})
