import { useAuthStore } from '@/stores/auth-store'
import React from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { useAppToastStore } from '@/stores/app-toast-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'

const mocks = vi.hoisted(() => ({
  updateAiSummary: vi.fn(),
  updateProactiveAstra: vi.fn(),
}))

vi.mock('@/lib/actions/profile', () => ({
  updateAiSummary: mocks.updateAiSummary,
  updateProactiveAstra: mocks.updateProactiveAstra,
}))

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})

describe('useAstraSettingsController', () => {
  beforeEach(() => {
    mocks.updateAiSummary.mockReset()
    useAppToastStore.getState().dismissAllToasts()
    mocks.updateProactiveAstra.mockReset()
  })

  it('owns optimistic updates, rollback, pending state, and summary invalidation', async () => {
    let rejectSummary!: (error: Error) => void
    let rejectProactive!: (error: Error) => void
    mocks.updateAiSummary.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectSummary = reject
      }),
    )
    const profile = createMockProfile({
      aiSummaryEnabled: false,
      proactiveAstraEnabled: false,
    })
    const patchProfile = vi.fn()
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    })
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries')
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
    const { result } = renderHook(
      () => useAstraSettingsController(profile, patchProfile),
      { wrapper },
    )

    act(() => result.current.onToggleSummary())

    expect(patchProfile).toHaveBeenCalledWith({ aiSummaryEnabled: true })
    await waitFor(() => expect(result.current.summaryPending).toBe(true))
    act(() => result.current.onToggleSummary())
    expect(mocks.updateAiSummary, 'a second press waits for the first save').toHaveBeenCalledTimes(1)

    rejectSummary(new Error('offline'))

    await waitFor(() => {
      expect(patchProfile).toHaveBeenLastCalledWith({ aiSummaryEnabled: false })
    })
    await waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message, 'the switch says why it went back').toBeTruthy())
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })

    mocks.updateProactiveAstra.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectProactive = reject
      }),
    )
    act(() => result.current.onToggleProactive())

    await waitFor(() => {
      expect(mocks.updateProactiveAstra).toHaveBeenCalledWith({ enabled: true }, 'account-a')
      expect(patchProfile).toHaveBeenLastCalledWith({ proactiveAstraEnabled: true })
      expect(result.current.proactivePending).toBe(true)
    })

    rejectProactive(new Error('offline'))

    await waitFor(() => {
      expect(patchProfile).toHaveBeenLastCalledWith({ proactiveAstraEnabled: false })
    })
  })
})

vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { features: {} } }) }))
