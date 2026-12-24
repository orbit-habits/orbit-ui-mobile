import React from 'react'
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { Profile } from '@orbit/shared/types/profile'
import en from '@orbit/shared/i18n/en.json'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY, plainTitle } from '@orbit/shared/utils'
import { asyncStorageMap, installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingActionsProvider, useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { OverlayHost } from '@/components/ui/overlay-host'
import { StoreBillingProvider } from '@/hooks/store-billing-provider'
import { useFirstUseNotifications } from '@/hooks/use-first-use-notifications'
import { useProfile } from '@/hooks/use-profile'
import { __setNotificationsModuleForTests, PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { setOnboardingProPending, useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT('en'), i18n: { language: 'en' } }),
}))
const opened = vi.hoisted(() => [] as string[])
vi.mock('expo-router', () => {
  const router = { navigate: () => {}, replace: (to: string) => { opened.push(to) } }
  return { useIsFocused: () => true, useRouter: () => router, router, useFocusEffect: (effect: () => void | (() => void)) => React.useEffect(effect, [effect]) }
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
  useFirstUseNotifications(useProfile().profile)
  return <OnboardingActionsProvider actions={actions} isLive><OnboardingFlow finalStepOnly={pendingPro === true} /></OnboardingActionsProvider>
}

const app = () => <QueryClientProvider client={harness.queryClient}><PushNotificationsProvider><StoreBillingProvider><OverlayHost><Visit /></OverlayHost></StoreBillingProvider></PushNotificationsProvider></QueryClientProvider>

const hosts = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string')
interface TextNode { children: unknown[] }
const textOf = (node: unknown): string => (node as TextNode).children.map((child) => typeof child === 'string' ? child : textOf(child)).join('')
const shows = (tree: ReactTestRenderer, text: string) => hosts(tree).some((node) => (String(node.type) === 'Text' && textOf(node) === text) || (node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === plainTitle(text)))

async function press(tree: ReactTestRenderer, label: string) {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === label || textOf(node) === label))!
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
    opened.length = 0
    vi.mocked(Notifications.requestPermissionsAsync).mockClear()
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

  it('on iOS shows the saved end in the same steps window, with no second window and no wait for UIKit', async () => {
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    Platform.OS = 'ios'
    try {
      const tree = await createFirstHabit()
      await vi.waitFor(() => expect(shows(tree, flow.guided.remind.line)).toBe(true))
      expect(stepsWindows(tree)).toHaveLength(1)
      await press(tree, flow.remind.deny)
      await vi.waitFor(() => expect(shows(tree, flow.done.title)).toBe(true))
      expect(stepsWindows(tree)).toHaveLength(1)
      expect(stepsWindows(tree)[0]?.props.visible).toBe(true)
      await act(() => tree.unmount())
    } finally {
      Platform.OS = 'android'
    }
  })

  it('saves the end on a skip', async () => {
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(app()); await Promise.resolve() })
    await press(tree, flow.skip)
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(sent(CREATE)).toBe(0)
    expect(asyncStorageMap.get(PENDING)).toBe('1')
    await act(() => tree.unmount())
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

  const permissionRequests = () => vi.mocked(Notifications.requestPermissionsAsync).mock.calls.length
  const cachedCompletion = () => harness.queryClient.getQueryData<Profile>(profileKeys.detail())?.hasCompletedOnboarding
  const serverHoldsTheEnd = () => {
    const profile = { ...harness.queryClient.getQueryData<Profile>(profileKeys.detail())!, hasCompletedOnboarding: true }
    harness.setRoute(`GET ${API.profile.get}`, () => Response.json(profile))
    return profile
  }

  async function expectExitWith(completionRequests: number) {
    await vi.waitFor(() => expect(opened).toEqual(['/(tabs)']))
    await vi.waitFor(() => expect(asyncStorageMap.get(PENDING)).toBeUndefined())
    expect(sent(COMPLETE)).toBe(completionRequests)
    expect(cachedCompletion()).toBe(true)
  }

  async function reachLastScreen() {
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    harness.setRoute(`GET ${API.notifications.subscriptions}`, () => Response.json({ items: [], max: 5 }))
    const tree = await createFirstHabit()
    await vi.waitFor(() => expect(shows(tree, flow.guided.remind.line)).toBe(true))
    await press(tree, flow.remind.deny)
    await vi.waitFor(() => expect(shows(tree, flow.done.title)).toBe(true))
    return tree
  }

  it('leaves with no second request, and the phone asks for notifications only after the exit', async () => {
    const tree = await reachLastScreen()
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    serverHoldsTheEnd()
    await act(() => new Promise((resolve) => { setTimeout(resolve, 50) }))
    expect(permissionRequests()).toBe(0)
    await press(tree, flow.done.seeDay)
    await expectExitWith(1)
    await vi.waitFor(() => expect(permissionRequests()).toBe(1))
    await act(() => tree.unmount())
  })

  it('saves again on the exit after a refused save', async () => {
    harness.setRoute(COMPLETE, refused)
    const tree = await reachLastScreen()
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    harness.setRoute(COMPLETE, () => new Response(null, { status: 204 }))
    await press(tree, flow.done.seeDay)
    await expectExitWith(2)
    await act(() => tree.unmount())
  })

  it('starts the exit once when the last button is pressed twice while the save runs', async () => {
    harness.setRoute(COMPLETE, refused)
    const tree = await reachLastScreen()
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    harness.setRoute(COMPLETE, async () => { await gate; return new Response(null, { status: 204 }) })
    await press(tree, flow.done.seeDay)
    await press(tree, flow.done.seeDay)
    await act(async () => { release(); await Promise.resolve() })
    await expectExitWith(2)
    await act(() => tree.unmount())
  })

  it('leaves with no second request when the account already holds the end', async () => {
    harness.queryClient.setQueryData(profileKeys.detail(), serverHoldsTheEnd())
    await setOnboardingProPending('user-1', true)
    let tree!: ReactTestRenderer
    await act(async () => { tree = create(app()); await Promise.resolve() })
    await expectExitWith(0)
    await act(() => tree.unmount())
  })
})
