import React from 'react'
import { Platform } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import { asyncStorageMap, installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingActionsProvider, useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { OverlayHost } from '@/components/ui/overlay-host'
import { StoreBillingProvider } from '@/hooks/store-billing-provider'
import { __setNotificationsModuleForTests, PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { setOnboardingProPending, useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
vi.mock('expo-router', () => {
  const router = { navigate: () => {}, replace: () => {} }
  return { useRouter: () => router, router }
})
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo', async (importOriginal) => ({ ...(await importOriginal<typeof import('expo')>()), isRunningInExpoGo: () => false }))

__setNotificationsModuleForTests(await import('expo-notifications'))
__setOrbitWidgetModuleForTests(new Proxy({}, { get: () => () => Promise.resolve() }) as Parameters<typeof __setOrbitWidgetModuleForTests>[0])

const harness = installHabitHookHarness()
const flow = en.onboarding.flow
const COMPLETE = `PUT ${API.profile.onboarding}`
const CREATE = `POST ${API.habits.create}`
const PENDING = buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'user-1')
const refused = () => Response.json({ error: 'refused' }, { status: 400 })
const sent = (route: string) => harness.requests.filter((request) => `${request.method} ${request.path}` === route).length

function Visit() {
  const actions = useLiveOnboardingActions()
  const pendingPro = useOnboardingProPending()
  return <OnboardingActionsProvider actions={actions} isLive><OnboardingFlow guided finalStepOnly={pendingPro === true} /></OnboardingActionsProvider>
}

const app = () => <QueryClientProvider client={harness.queryClient}><PushNotificationsProvider><StoreBillingProvider><OverlayHost><Visit /></OverlayHost></StoreBillingProvider></PushNotificationsProvider></QueryClientProvider>

const hosts = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string')
interface TextNode { children: unknown[] }
const textOf = (node: unknown): string => (node as TextNode).children.map((child) => typeof child === 'string' ? child : textOf(child)).join('')
const shows = (tree: ReactTestRenderer, text: string) => hosts(tree).some((node) => String(node.type) === 'Text' && textOf(node) === text)

async function press(tree: ReactTestRenderer, label: string) {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && textOf(node) === label)!
  await act(async () => { (button.props.onPress as () => void)(); await Promise.resolve() })
}

const stepsWindows = (tree: ReactTestRenderer) => hosts(tree).filter((node) => String(node.type) === 'Modal' && node.props.transparent !== true)

async function createFirstHabit() {
  let tree!: ReactTestRenderer
  await act(async () => { tree = create(app()); await Promise.resolve() })
  const field = hosts(tree).find((node) => String(node.type) === 'TextInput')!
  await act(() => { (field.props.onChangeText as (value: string) => void)('Walk every day at 18:00') })
  await press(tree, flow.continue)
  expect(sent(COMPLETE)).toBe(0)
  await press(tree, flow.create)
  return tree
}

describe('the saved end of the introduction', () => {
  beforeEach(async () => {
    await setOnboardingProPending('user-1', false)
    const profile = createMockProfile({ hasCompletedOnboarding: false, hasProAccess: true, isTrialActive: false, isLifetimePro: true, trialEndsAt: null, timeZone: 'UTC' })
    harness.queryClient.setQueryData(profileKeys.detail(), profile)
    harness.setRoute(`GET ${API.profile.get}`, () => Response.json(profile))
    harness.setRoute(CREATE, () => Response.json({ id: 'habit-1' }, { status: 201 }))
    harness.setRoute(COMPLETE, () => new Response(null, { status: 204 }))
    useOnboardingDraftStore.setState({ introSeen: true, habits: [] })
  })

  it('reaches the server and the phone as soon as the first habit exists, and keeps the step in view', async () => {
    const tree = await createFirstHabit()
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    await vi.waitFor(() => expect(shows(tree, flow.guided.remind.line)).toBe(true))
    expect(asyncStorageMap.get(PENDING)).toBe('1')
    await act(() => tree.unmount())
  })

  it('on iOS keeps the steps window through the saved end until UIKit finishes its dismissal', async () => {
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    Platform.OS = 'ios'
    try {
      const tree = await createFirstHabit()
      await vi.waitFor(() => expect(shows(tree, flow.guided.remind.line)).toBe(true))
      await press(tree, flow.remind.deny)
      await vi.waitFor(() => expect(stepsWindows(tree)[0]?.props.visible).toBe(false))
      expect(shows(tree, flow.done.title)).toBe(false)
      await act(async () => { (stepsWindows(tree)[0]!.props.onDismiss as () => void)(); await Promise.resolve() })
      expect(shows(tree, flow.done.title)).toBe(true)
      await act(() => tree.unmount())
    } finally {
      Platform.OS = 'android'
    }
  })

  it('saves nothing while the habit does not exist', async () => {
    harness.setRoute(CREATE, refused)
    const tree = await createFirstHabit()
    await vi.waitFor(() => expect(sent(CREATE)).toBe(1))
    expect(sent(COMPLETE)).toBe(0)
    expect(asyncStorageMap.has(PENDING)).toBe(false)
    await act(() => tree.unmount())
  })

  it('keeps the trial step for the next visit after a refused save', async () => {
    harness.setRoute(COMPLETE, refused)
    const first = await createFirstHabit()
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    await act(() => first.unmount())
    let next!: ReactTestRenderer
    await act(async () => { next = create(app()); await Promise.resolve() })
    expect(asyncStorageMap.get(PENDING)).toBe('1')
    expect(hosts(next).some((node) => String(node.type) === 'TextInput')).toBe(false)
    await act(() => next.unmount())
  })
})
