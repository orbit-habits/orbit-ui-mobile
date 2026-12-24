import type { ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { useSetupSteps, type SetupSteps } from '@/components/today/use-setup-steps'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let page: ReactTestRenderer
let current: SetupSteps | null = null

function Probe() {
  current = useSetupSteps(true)
  return null
}

async function mount(profile: Profile) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  const tree: ReactNode = <QueryClientProvider client={client}><Probe /></QueryClientProvider>
  await act(() => { page = create(tree) })
}

beforeEach(async () => {
  current = null
  useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
  await AsyncStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
  await useUIStore.persist.rehydrate()
  useAuthStore.setState({ isAuthenticated: true })
})
afterEach(async () => {
  await act(() => page.unmount())
  vi.restoreAllMocks()
})

describe('first steps on the dial', () => {
  it('shows the three steps with the done state of the profile', async () => {
    await mount(createMockProfile({ isTrialActive: false, hasCreatedFirstHabit: true, hasTriedAstra: true }))
    expect(current?.items).toEqual([{ key: 'createHabit', done: true }, { key: 'logHabit', done: false }, { key: 'tryAstra', done: true }])
  })

  it.each(['trial', 'complete'])('shows no step for %s', async (state) => {
    await mount(createMockProfile(state === 'trial' ? { isTrialActive: true } : { isTrialActive: false, hasCompletedOnboardingChecklist: true }))
    expect(current).toBeNull()
  })

  it('dismisses the steps and keeps them away', async () => {
    await mount(createMockProfile({ isTrialActive: false }))
    await act(async () => { current?.dismiss(); await Promise.resolve() })
    expect(current).toBeNull()
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true)
  })

  it('reports a failed save and lets the person retry', async () => {
    await mount(createMockProfile({ isTrialActive: false }))
    vi.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('Storage is full'))
    await act(async () => { current?.dismiss(); await Promise.resolve() })
    expect(current?.failed).toBe(true)
    expect(useUIStore.getState().setupChecklistDismissed).toBe(false)
    await act(async () => { current?.dismiss(); await Promise.resolve() })
    expect(current).toBeNull()
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true)
  })
})
