import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import { MARKETING_CONSENT_MILESTONE_KEY } from '@orbit/shared/stores'
import type { Profile } from '@orbit/shared/types/profile'

import { EditNameSheet } from '@/app/(tabs)/profile/_components/edit-name-sheet'
import { usePreferenceControls } from '@/app/use-preference-controls'
import { MarketingConsentPrompt } from '@/components/marketing-consent/marketing-consent-prompt'
import { MarketingConsentSection } from '@/components/marketing-consent/marketing-consent-section'
import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAuthStore } from '@/stores/auth-store'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'

const TestRenderer = require('react-test-renderer')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@lodev09/react-native-true-sheet', async () => await import('@/__tests__/support/native-sheet-double'))
vi.mock('react-i18next', () => {
  const i18n = { language: 'en', changeLanguage: () => Promise.resolve() }
  return { useTranslation: () => ({ t: (key: string) => key, i18n }) }
})

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
let preferences: ReturnType<typeof usePreferenceControls>
let astra: ReturnType<typeof useAstraSettingsController>

function Preferences() {
  preferences = usePreferenceControls()
  return null
}

function Astra() {
  const { profile, patchProfile } = useProfile()
  astra = useAstraSettingsController(profile, patchProfile)
  return null
}

function act(change: () => unknown) {
  return TestRenderer.act(async () => { await change() })
}

async function mount(element: React.ReactElement, profile = createMockProfile()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  queryClient.setQueryData(profileKeys.detail(), profile)
  let tree!: import('react-test-renderer').ReactTestRenderer
  await act(() => {
    tree = TestRenderer.create(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>)
  })
  return { queryClient, tree }
}

type Tree = import('react-test-renderer').ReactTestRenderer

function press(tree: Tree, matches: (props: Record<string, unknown>) => boolean) {
  const node = tree.root.findAll((candidate) => typeof candidate.props.onPress === 'function' && matches(candidate.props))[0]!
  ;(node.props as { onPress: () => void }).onPress()
}

const places: {
  place: string
  element: React.ReactElement
  one: Partial<Profile>
  two: Partial<Profile>
  start: (tree: Tree) => unknown
}[] = [
  { place: 'week start', element: <Preferences />, one: { weekStartDay: 0 }, two: { weekStartDay: 1 }, start: () => preferences.weekStartMutation.mutate(1) },
  { place: 'clock format', element: <Preferences />, one: { uses24HourClock: true }, two: { uses24HourClock: false }, start: () => preferences.clockFormatMutation.mutate(false) },
  { place: 'timezone', element: <Preferences />, one: { timeZone: 'UTC' }, two: { timeZone: 'Europe/Lisbon' }, start: () => preferences.timeZoneMutation.mutate('Asia/Tokyo') },
  { place: 'mascot motion', element: <Preferences />, one: { mascotMotionEnabled: true }, two: { mascotMotionEnabled: false }, start: () => preferences.mascotMotion.toggle() },
  { place: 'Astra summary', element: <Astra />, one: { hasProAccess: true, aiSummaryEnabled: false }, two: { aiSummaryEnabled: true }, start: () => astra.onToggleSummary() },
  { place: 'proactive Astra', element: <Astra />, one: { hasProAccess: true, proactiveAstraEnabled: false }, two: { proactiveAstraEnabled: true }, start: () => astra.onToggleProactive() },
  {
    place: 'name sheet',
    element: <EditNameSheet open onClose={() => {}} />,
    one: { name: 'Alex' },
    two: { name: 'Bruna' },
    start: async (tree) => {
      await act(() => (tree.root.findAll((node) => node.props.testID === 'edit-name-input')[0]!.props as { onChangeText: (value: string) => void }).onChangeText('Ana'))
      ;(tree.root.findAll((node) => Boolean(node.props.onClick) && node.props.children === 'common.save')[0]!.props as { onClick: () => void }).onClick()
    },
  },
  { place: 'consent section', element: <MarketingConsentSection />, one: { marketingEmailConsent: null }, two: { marketingEmailConsent: false }, start: (tree) => press(tree, (props) => props.testID === 'button-primary-sm') },
  {
    place: 'consent prompt',
    element: <MarketingConsentPrompt suppressed={false} />,
    one: { marketingEmailConsent: null },
    two: { marketingEmailConsent: false },
    start: async (tree) => {
      await act(() => useReferralPromptStore.getState().armConsentPrompt(MARKETING_CONSENT_MILESTONE_KEY))
      await vi.waitFor(() => expect(tree.root.findAllByType(PromptSheet)).toHaveLength(1))
      ;(tree.root.findAllByType(PromptSheet)[0]!.props as { onPrimary: () => void }).onPrimary()
    },
  },
]

async function failSave({ element, one, two, start }: (typeof places)[number], switchAccount: boolean) {
  const accountOne = createMockProfile(one)
  const accountTwo = createMockProfile({ ...one, ...two })
  let release!: (response: Response) => void
  fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { release = resolve }))
  const { queryClient, tree } = await mount(element, accountOne)
  await start(tree)
  await TestRenderer.act(async () => { await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1)) })
  if (switchAccount) {
    advanceAccountGeneration()
    await act(() => { queryClient.setQueryData(profileKeys.detail(), accountTwo) })
  }
  fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
  await TestRenderer.act(async () => {
    release(Response.json({ error: 'Bad request' }, { status: 400 }))
    await vi.waitFor(() => expect(queryClient.isMutating()).toBe(0))
  })
  return { saved: queryClient.getQueryData<Profile>(profileKeys.detail()), accountOne, accountTwo }
}

describe('mobile useAccountScopedMutation', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    useAuthStore.setState({ isAuthenticated: true })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(places)('keeps the $place of the next account when the old save fails late', async (place) => {
    const { saved, accountTwo } = await failSave(place, true)

    expect(saved).toEqual(accountTwo)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each(places)('rolls the $place back when the save fails with no account change', async (place) => {
    const { saved, accountOne } = await failSave(place, false)

    expect(saved).toEqual(accountOne)
  })

  it.each([false, true])('runs or drops every callback of a good answer, with an account change %s', async (switchAccount) => {
    const onSuccess = vi.fn()
    const onSettled = vi.fn()
    const perCall = { onSuccess: vi.fn(), onError: vi.fn(), onSettled: vi.fn() }
    let release!: (value: string) => void
    let mutation!: ReturnType<typeof useAccountScopedMutation<string, Error, string>>
    function Harness() {
      mutation = useAccountScopedMutation({
        mutationFn: (input: string) => new Promise<string>((resolve) => { release = () => resolve(`saved ${input}`) }),
        onSuccess,
        onSettled,
      })
      return null
    }
    const { queryClient } = await mount(<Harness />)

    await act(() => { mutation.mutate('name', perCall) })
    if (switchAccount) advanceAccountGeneration()
    await act(() => { release('') })
    await TestRenderer.act(async () => { await vi.waitFor(() => expect(queryClient.isMutating()).toBe(0)) })
    await vi.waitFor(() => expect(mutation.variables).toBe('name'))

    for (const callback of [onSuccess, onSettled, perCall.onSuccess, perCall.onSettled]) {
      expect(callback).toHaveBeenCalledTimes(switchAccount ? 0 : 1)
    }
    if (!switchAccount) expect(perCall.onSuccess.mock.calls[0]!.slice(0, 2)).toEqual(['saved name', 'name'])
    expect(perCall.onError).not.toHaveBeenCalled()
  })
})
