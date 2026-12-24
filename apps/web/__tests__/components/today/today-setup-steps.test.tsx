import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { PreloadedProfileContext } from '@/hooks/use-profile'
import { useSetupSteps } from '@/components/today/use-setup-steps'
import { useUIStore } from '@/stores/ui-store'

function steps(profile: Profile) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
    <NextIntlClientProvider locale="en" messages={en}><QueryClientProvider client={client}><PreloadedProfileContext.Provider value={profile}>{children}</PreloadedProfileContext.Provider></QueryClientProvider></NextIntlClientProvider>
  )
  return renderHook(() => useSetupSteps(true), { wrapper })
}

beforeEach(async () => {
  useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
  localStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
  await useUIStore.persist.rehydrate()
})
afterEach(() => vi.restoreAllMocks())

describe('first steps on the dial', () => {
  it('shows the three steps with the done state of the profile', () => {
    const { result } = steps(createMockProfile({ isTrialActive: false, hasCreatedFirstHabit: true, hasTriedAstra: true }))
    expect(result.current?.items).toEqual([{ key: 'createHabit', done: true }, { key: 'logHabit', done: false }, { key: 'tryAstra', done: true }])
  })

  it.each(['trial', 'complete'])('shows no step for %s', (state) => {
    const { result } = steps(createMockProfile(state === 'trial' ? { isTrialActive: true } : { isTrialActive: false, hasCompletedOnboardingChecklist: true }))
    expect(result.current).toBeNull()
  })

  it('dismisses the steps and keeps them away', async () => {
    const { result } = steps(createMockProfile({ isTrialActive: false }))
    act(() => { result.current?.dismiss() })
    await waitFor(() => expect(result.current).toBeNull())
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true)
  })

  it('keeps the steps away after the store loads again', async () => {
    const first = steps(createMockProfile({ isTrialActive: false }))
    act(() => { first.result.current?.dismiss() })
    await waitFor(() => expect(first.result.current).toBeNull())
    first.unmount()
    await act(async () => { await useUIStore.persist.rehydrate() })
    expect(steps(createMockProfile({ isTrialActive: false })).result.current).toBeNull()
  })

  it('reports a failed save and lets the person retry', async () => {
    const { result } = steps(createMockProfile({ isTrialActive: false }))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('Storage is full') })
    act(() => { result.current?.dismiss() })
    await waitFor(() => expect(result.current?.failed).toBe(true))
    expect(useUIStore.getState().setupChecklistDismissed).toBe(false)
    act(() => { result.current?.dismiss() })
    await waitFor(() => expect(result.current).toBeNull())
    expect(useUIStore.getState().setupChecklistDismissed).toBe(true)
  })
})
