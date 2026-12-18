import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { API } from '@orbit/shared/api'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { OverlayHost } from '@/components/ui/overlay-host'

const mocks = vi.hoisted(() => ({ api: vi.fn() }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ navigate: vi.fn(), replace: vi.fn() }) }))
vi.mock('@/lib/api-client', () => ({ apiClient: mocks.api }))
vi.mock('@/lib/onboarding-attestation', () => ({
  canAttestOnboarding: () => true,
  createOnboardingAttester: () => Promise.resolve({ platform: 'android', enroll: () => Promise.resolve({ platform: 'android', token: 'enrollment-proof' }), assert: () => Promise.resolve({ platform: 'android', token: 'setup-proof' }) }),
}))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: undefined, refetch: vi.fn() }) }))
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ isLoading: false, isSupported: true, permissionStatus: 'undetermined', permissionCanAskAgain: true, registrationStatus: 'idle', requestPermissionOutcome: vi.fn() }),
}))
vi.mock('@/lib/queued-api-mutation', () => ({ performQueuedApiMutation: vi.fn() }))
vi.mock('@/components/onboarding/onboarding-actions-context', () => ({
  useOnboardingActions: () => ({ createHabit: vi.fn(), updateHabit: vi.fn(), deferPushRegistration: vi.fn(), recordCompletion: () => Promise.resolve(), finishOnboarding: vi.fn() }),
  useOnboardingIsLive: () => false,
}))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: () => React.createElement('ProStep') }))
vi.mock('@/components/shell/flow-shell', () => ({
  FlowShell: ({ header, action, notice, children }: { header: React.ReactNode; action: React.ReactNode; notice?: React.ReactNode; children: React.ReactNode }) => React.createElement('FlowShell', null, header, notice, children, action),
}))
vi.mock('@/components/ui/app-text-input', () => ({ AppTextInput: (props: Record<string, unknown>) => React.createElement('TextInput', props) }))

interface TestNode { type: unknown; props: Record<string, unknown>; children: unknown[]; findAll(predicate: (node: TestNode) => boolean): TestNode[] }
interface TestTree { root: TestNode; unmount(): void }
const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void | Promise<void>): Promise<void> } = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const flow = en.onboarding.flow
const trees: TestTree[] = []
const answer = (emoji: string) => ({ emoji, frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
const hosts = (tree: TestTree) => tree.root.findAll((node) => typeof node.type === 'string')
const textOf = (node: TestNode): string => node.children.map((child) => typeof child === 'string' ? child : textOf(child as TestNode)).join('')
const heading = (tree: TestTree) => hosts(tree).filter((node) => node.type === 'Text' && node.props.accessibilityRole === 'header').map(textOf).at(-1)

async function press(tree: TestTree, label: string) {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === label || textOf(node) === label))
  if (!button) throw new Error(`no button ${label}`)
  await TestRenderer.act(async () => { (button.props.onPress as () => void)(); await Promise.resolve(); await Promise.resolve() })
}

function holdTransport() {
  const held = new Map<string, (value: unknown) => void>()
  mocks.api.mockImplementation((path: string, options: { body?: string }) => {
    if (path === API.onboarding.challenge) return Promise.resolve({ challenge: 'server-challenge', expiresAtUtc: '2099-01-01T00:00:00Z' })
    if (path === API.onboarding.install) return Promise.resolve({ installId: 'signed-install', expiresAtUtc: '2099-01-01T00:00:00Z' })
    return new Promise((resolve) => { held.set(String((JSON.parse(String(options.body)) as { title: string }).title), resolve) })
  })
  return {
    opened: (title: string) => held.has(title),
    release: (title: string, value: unknown) => TestRenderer.act(async () => { held.get(title)!(value); await Promise.resolve() }),
  }
}

async function settle(until: () => boolean) {
  for (let turn = 0; turn < 50 && !until(); turn += 1) await TestRenderer.act(async () => { await Promise.resolve() })
}

beforeEach(() => {
  vi.clearAllMocks()
  useOnboardingDraftStore.setState({ introSeen: true, habits: [] })
})
afterEach(async () => {
  await TestRenderer.act(() => { for (const tree of trees.splice(0)) tree.unmount() })
})

it('gives a starter tapped while the signed-out read of the first phrase is open its own proposal', async () => {
  const transport = holdTransport()
  let tree!: TestTree
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OverlayHost><OnboardingFlow guided /></OverlayHost></QueryClientProvider>)
    await Promise.resolve()
  })
  trees.push(tree)
  const field = hosts(tree).find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === flow.guided.what.question)!
  await TestRenderer.act(() => { (field.props.onChangeText as (value: string) => void)('Walk') })
  await press(tree, flow.continue)
  await settle(() => transport.opened('Walk'))
  expect(transport.opened('Walk')).toBe(true)
  await press(tree, flow.back)
  await press(tree, flow.what.starterLabels.water)
  await settle(() => transport.opened(flow.what.starters.water))
  expect(transport.opened(flow.what.starters.water)).toBe(true)
  await transport.release('Walk', answer('🚶'))
  await transport.release(flow.what.starters.water, answer('💧'))
  expect(heading(tree)).toBe(flow.guided.summary.question)
  const emoji = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === en.habits.form.emojiOpenPicker)!
  expect(textOf(emoji)).toBe('💧')
})
