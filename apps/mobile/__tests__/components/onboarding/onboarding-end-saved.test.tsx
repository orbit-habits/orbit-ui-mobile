import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import type { Profile } from '@orbit/shared/types/profile'
import { buildAccountScopedStorageKey, ONBOARDING_PRO_PENDING_KEY } from '@orbit/shared/utils'
import { asyncStorageMap, installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { OnboardingActionsProvider, useLiveOnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { OverlayHost } from '@/components/ui/overlay-host'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

const edge = vi.hoisted(() => ({ language: 'en', opened: [] as string[] }))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(edge.language), i18n: { language: edge.language } }),
}))
vi.mock('expo-router', () => {
  const router = { navigate: (to: string) => { edge.opened.push(to) }, replace: (to: string) => { edge.opened.push(to) } }
  return { useRouter: () => router, router }
})
vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ isLoading: false, isSupported: true, permissionStatus: 'undetermined', permissionCanAskAgain: true, registrationStatus: 'idle', requestPermissionOutcome: () => Promise.resolve('denied') }),
}))
vi.mock('@/components/onboarding/onboarding-pro-step', () => ({ OnboardingProStep: () => React.createElement('ProStep') }))

const harness = installHabitHookHarness()
const COMPLETE = `PUT ${API.profile.onboarding}`
const CREATE = `POST ${API.habits.create}`
const PENDING = buildAccountScopedStorageKey(ONBOARDING_PRO_PENDING_KEY, 'user-1')
const sent = (route: string) => harness.requests.filter((request) => `${request.method} ${request.path}` === route).length

function LiveFlow({ finalStepOnly }: Readonly<{ finalStepOnly: boolean }>) {
  const actions = useLiveOnboardingActions()
  return <OnboardingActionsProvider actions={actions} isLive><OnboardingFlow guided finalStepOnly={finalStepOnly} /></OnboardingActionsProvider>
}

const flowTree = (finalStepOnly = false) => <QueryClientProvider client={harness.queryClient}><OverlayHost><LiveFlow finalStepOnly={finalStepOnly} /></OverlayHost></QueryClientProvider>
const hosts = (tree: ReactTestRenderer) => tree.root.findAll((node) => typeof node.type === 'string')
interface TextNode { children: unknown[] }
const textOf = (node: unknown): string => (node as TextNode).children.map((child) => typeof child === 'string' ? child : textOf(child)).join('')
const shows = (tree: ReactTestRenderer, text: string) => hosts(tree).some((node) => String(node.type) === 'Text' && textOf(node) === text)

async function mountAtFirstQuestion(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer
  await act(async () => { tree = create(flowTree()); await Promise.resolve() })
  return tree
}

async function press(tree: ReactTestRenderer, label: string) {
  const button = hosts(tree).find((node) => node.props.accessibilityRole === 'button' && (node.props.accessibilityLabel === label || textOf(node) === label))
  if (!button) throw new Error(`no button ${label}`)
  await act(async () => { (button.props.onPress as () => void)(); await Promise.resolve() })
}

describe.each([{ language: 'en', messages: en, phrase: 'Walk every day at 18:00' }, { language: 'pt-BR', messages: ptBR, phrase: 'Caminhar todo dia às 18:00' }] as const)('the saved end of the introduction in $language', ({ language, messages, phrase }) => {
  const flow = messages.onboarding.flow
  const { line } = flow.guided.remind

  beforeEach(async () => {
    edge.language = language
    edge.opened.length = 0
    await setOnboardingProPending('user-1', false)
    const profile = createMockProfile({ hasCompletedOnboarding: false, hasProAccess: true, isTrialActive: false, isLifetimePro: true, trialEndsAt: null, timeZone: 'UTC', language })
    harness.queryClient.setQueryData(profileKeys.detail(), profile)
    harness.setRoute('GET ' + API.profile.get, () => Response.json(profile))
    harness.setRoute(CREATE, () => Response.json({ id: 'habit-1' }, { status: 201 }))
    harness.setRoute(COMPLETE, () => new Response(null, { status: 204 }))
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    useOnboardingDraftStore.setState({ introSeen: true, habits: [] })
  })

  async function reachSummary(tree: ReactTestRenderer) {
    const field = hosts(tree).find((node) => String(node.type) === 'TextInput')!
    await act(() => { (field.props.onChangeText as (value: string) => void)(phrase) })
    await press(tree, flow.continue)
  }

  it('reaches the server and the phone as soon as the first habit exists, and keeps the person on the step in view', async () => {
    const tree = await mountAtFirstQuestion()
    await reachSummary(tree)
    expect(sent(COMPLETE)).toBe(0)
    await press(tree, flow.create)
    await vi.waitFor(() => expect(shows(tree, line)).toBe(true))
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(asyncStorageMap.get(PENDING)).toBe('1')
    await act(() => { tree.update(flowTree(true)) })
    expect(shows(tree, line)).toBe(true)
    await act(() => tree.unmount())
  })

  it('leaves with no second request', async () => {
    const tree = await mountAtFirstQuestion()
    await reachSummary(tree)
    await press(tree, flow.create)
    await vi.waitFor(() => expect(shows(tree, line)).toBe(true))
    await press(tree, flow.remind.deny)
    await press(tree, flow.done.seeDay)
    await vi.waitFor(() => expect(edge.opened).toEqual(['/(tabs)']))
    expect(sent(COMPLETE)).toBe(1)
    expect(harness.queryClient.getQueryData<Profile>(profileKeys.detail())?.hasCompletedOnboarding).toBe(true)
    expect(asyncStorageMap.has(PENDING)).toBe(false)
    await act(() => tree.unmount())
  })

  it('saves nothing while the habit is not created, and saves again on the exit after a refused save', async () => {
    harness.setRoute(CREATE, () => Response.json({ error: 'refused' }, { status: 400 }))
    harness.setRoute(COMPLETE, () => Response.json({ error: 'refused' }, { status: 400 }))
    const tree = await mountAtFirstQuestion()
    await reachSummary(tree)
    await press(tree, flow.create)
    await vi.waitFor(() => expect(sent(CREATE)).toBe(1))
    expect(sent(COMPLETE)).toBe(0)
    expect(asyncStorageMap.has(PENDING)).toBe(false)
    harness.setRoute(CREATE, () => Response.json({ id: 'habit-1' }, { status: 201 }))
    await vi.waitFor(() => press(tree, flow.retry))
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    await vi.waitFor(() => expect(shows(tree, line)).toBe(true))
    await press(tree, flow.remind.deny)
    harness.setRoute(COMPLETE, () => new Response(null, { status: 204 }))
    await press(tree, flow.done.seeDay)
    await vi.waitFor(() => expect(edge.opened).toEqual(['/(tabs)']))
    expect(sent(COMPLETE)).toBe(2)
    await act(() => tree.unmount())
  })

  it('saves the end on a skip', async () => {
    const tree = await mountAtFirstQuestion()
    await press(tree, flow.skip)
    await vi.waitFor(() => expect(sent(COMPLETE)).toBe(1))
    expect(asyncStorageMap.get(PENDING)).toBe('1')
    await act(() => tree.unmount())
  })
})
