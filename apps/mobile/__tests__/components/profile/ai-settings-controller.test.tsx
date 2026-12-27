import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import { useAppToastStore } from '@/stores/app-toast-store'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAiSettingsController } from '@/components/profile/ai-settings-controller'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => ({
  performQueuedApiMutation: vi.fn(),
}))

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: mocks.performQueuedApiMutation,
}))

describe('useAiSettingsController', () => {
  beforeEach(() => {
    mocks.performQueuedApiMutation.mockReset()
  })

  it('owns offline dedupe, optimistic rollback, pending state, and summary invalidation', async () => {
    let rejectSummary!: (error: Error) => void
    let rejectProactive!: (error: Error) => void
    mocks.performQueuedApiMutation.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectSummary = reject
      }),
    )
    const profile = createMockProfile({
      aiSummaryEnabled: false,
      proactiveAiEnabled: false,
    })
    const patchProfile = vi.fn()
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    })
    const invalidateQueries = vi.spyOn(queryClient, 'invalidateQueries')
    let controller: ReturnType<typeof useAiSettingsController> | undefined

    function Harness() {
      controller = useAiSettingsController(profile, patchProfile)
      return null
    }

    TestRenderer.act(() => {
      TestRenderer.create(
        <QueryClientProvider client={queryClient}>
          <Harness />
        </QueryClientProvider>,
      )
    })
    if (!controller) throw new Error('Orbit settings controller did not render')

    TestRenderer.act(() => controller?.onToggleSummary())
    await vi.waitFor(() => {
      expect(controller?.summaryPending).toBe(true)
    })
    TestRenderer.act(() => controller?.onToggleSummary())
    expect(mocks.performQueuedApiMutation, 'a second press waits for the first save').toHaveBeenCalledTimes(1)

    expect(mocks.performQueuedApiMutation).toHaveBeenCalledWith({
      type: 'setAiSummary',
      scope: 'profile',
      endpoint: API.profile.aiSummary,
      method: 'PUT',
      payload: { enabled: true },
      dedupeKey: 'profile-ai-summary',
    })
    expect(patchProfile).toHaveBeenCalledWith({ aiSummaryEnabled: true })

    rejectSummary(new Error('offline'))
    await vi.waitFor(() => {
      expect(patchProfile).toHaveBeenLastCalledWith({ aiSummaryEnabled: false })
    })
    await vi.waitFor(() => expect(useAppToastStore.getState().currentToast?.toast.message, 'the switch says why it went back').toBeTruthy())

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: habitKeys.summaryPrefix(),
    })

    mocks.performQueuedApiMutation.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectProactive = reject
      }),
    )
    TestRenderer.act(() => controller?.onToggleProactive())
    await vi.waitFor(() => {
      expect(controller?.proactivePending).toBe(true)
    })

    expect(mocks.performQueuedApiMutation).toHaveBeenLastCalledWith({
      type: 'setProactiveAi',
      scope: 'profile',
      endpoint: API.profile.proactiveAi,
      method: 'PUT',
      payload: { enabled: true },
      dedupeKey: 'profile-proactive-ai',
    })
    expect(patchProfile).toHaveBeenLastCalledWith({ proactiveAiEnabled: true })

    rejectProactive(new Error('offline'))
    await vi.waitFor(() => {
      expect(patchProfile).toHaveBeenLastCalledWith({ proactiveAiEnabled: false })
    })
  })
})

vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { features: {} } }) }))
