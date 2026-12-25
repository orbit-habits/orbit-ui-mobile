import AsyncStorage from '@react-native-async-storage/async-storage'
import React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { habitKeys, goalKeys, gamificationKeys, profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'

import { useOnboardingFlush } from '@/hooks/use-onboarding-flush'
import { setAccountId } from '@/lib/account-scope'
import { useAppToastStore } from '@/stores/app-toast-store'
import { advanceSessionEpoch } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => {
  const draftState = {
    _hasHydrated: true,
    pending: true,
    pushPermissionGranted: false,
    pushRegistrationFailed: false,
    reset: vi.fn(),
    markPushRegistrationFailed: vi.fn(),
    hasPendingAnswers() {
      return this.pending
    },
  }

  const queryClient = {
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
    isMutating: () => 0,
  }

  return {
    authState: { isAuthenticated: true },
    draftState,
    queryClient,
    profile: { hasCompletedOnboarding: false },
    captureError: vi.fn(),
    requestPermissionOutcome: vi.fn(() => Promise.resolve('granted')),
    applyOnboarding: vi.fn((_isCurrent?: () => boolean) => Promise.resolve({
      applied: true,
      createdHabitCount: 1,
      createdGoal: false,
      loggedFirstHabit: false,
    })),
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => mocks.queryClient,
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => unknown) =>
    selector(mocks.authState),
}))

vi.mock('@/stores/onboarding-draft-store', () => {
  const store = (selector: (state: typeof mocks.draftState) => unknown) =>
    selector(mocks.draftState)
  store.getState = () => mocks.draftState
  return {
    useOnboardingDraftStore: store,
    useOnboardingDraftHydrated: () => mocks.draftState._hasHydrated,
  }
})

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: mocks.profile }),
}))

vi.mock('@/lib/sentry', () => ({
  captureError: mocks.captureError,
}))

vi.mock('@/hooks/use-apply-onboarding', () => ({
  useApplyOnboarding: () => mocks.applyOnboarding,
}))

vi.mock('@/hooks/use-push-notifications', () => ({
  usePushNotifications: () => ({ requestPermissionOutcome: mocks.requestPermissionOutcome }),
}))

async function renderFlush() {
  function Harness() {
    useOnboardingFlush()
    return null
  }

  await TestRenderer.act(async () => {
    TestRenderer.create(<Harness />)
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('useOnboardingFlush', () => {
  beforeEach(() => {
    vi.spyOn(AsyncStorage, 'setItem')
    setAccountId('user-1')
    mocks.authState.isAuthenticated = true
    mocks.draftState._hasHydrated = true
    mocks.draftState.pending = true
    mocks.draftState.pushPermissionGranted = false
    mocks.draftState.pushRegistrationFailed = false
    mocks.profile.hasCompletedOnboarding = false
    mocks.captureError.mockClear()
    mocks.draftState.reset.mockClear()
    mocks.draftState.markPushRegistrationFailed.mockClear()
    mocks.requestPermissionOutcome.mockClear()
    mocks.requestPermissionOutcome.mockResolvedValue('granted')
    mocks.queryClient.setQueryData.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()
    mocks.applyOnboarding.mockClear()
    mocks.applyOnboarding.mockResolvedValue({
      applied: true,
      createdHabitCount: 1,
      createdGoal: false,
      loggedFirstHabit: false,
    })
  })

  it('abandons an apply completed after account replacement', async () => {
    mocks.draftState.pushPermissionGranted = true
    let finishApply!: (value: { applied: boolean; createdHabitCount: number; createdGoal: boolean; loggedFirstHabit: boolean }) => void
    mocks.applyOnboarding.mockReturnValueOnce(new Promise((resolve) => { finishApply = resolve }))

    function Harness() {
      useOnboardingFlush()
      return null
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Harness />)
      await Promise.resolve()
    })
    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)
    setAccountId('user-2')
    const isCurrent = mocks.applyOnboarding.mock.calls[0]?.[0]
    if (!isCurrent) throw new Error('expected an account guard')
    expect(isCurrent()).toBe(false)
    mocks.profile.hasCompletedOnboarding = true
    await TestRenderer.act(async () => {
      finishApply({ applied: true, createdHabitCount: 1, createdGoal: false, loggedFirstHabit: false })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mocks.requestPermissionOutcome).not.toHaveBeenCalled()
    expect(mocks.draftState.reset).not.toHaveBeenCalled()
    expect(mocks.queryClient.setQueryData).not.toHaveBeenCalled()
  })

  it.each([
    ['replacement', 'user-2'],
    ['same-account recovery', 'user-1'],
  ])('restarts a pending draft after %s settles an obsolete apply', async (_transition, accountId) => {
    let finishApply!: (value: { applied: boolean; createdHabitCount: number; createdGoal: boolean; loggedFirstHabit: boolean }) => void
    mocks.applyOnboarding.mockReturnValueOnce(new Promise((resolve) => { finishApply = resolve }))

    function Harness() {
      useOnboardingFlush()
      return null
    }

    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Harness />)
      await Promise.resolve()
    })
    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)

    setAccountId(accountId)
    advanceSessionEpoch()
    await TestRenderer.act(async () => {
      tree.update(<Harness />)
      await Promise.resolve()
    })
    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)

    await TestRenderer.act(async () => {
      finishApply({ applied: true, createdHabitCount: 1, createdGoal: false, loggedFirstHabit: false })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(2)
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(`orbit_onboarding_pro_pending:${accountId}`, '1')
    expect(mocks.draftState.reset).toHaveBeenCalledTimes(1)
    expect(mocks.queryClient.setQueryData).toHaveBeenCalledTimes(1)
  })

  it('keeps the new account draft when permission finishes after replacement', async () => {
    mocks.draftState.pushPermissionGranted = true
    let finishPermission!: (outcome: string) => void
    mocks.requestPermissionOutcome.mockReturnValueOnce(new Promise((resolve) => { finishPermission = resolve }))

    function Harness() {
      useOnboardingFlush()
      return null
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Harness />)
      await Promise.resolve()
    })
    expect(mocks.requestPermissionOutcome).toHaveBeenCalledTimes(1)
    setAccountId('user-2')
    mocks.profile.hasCompletedOnboarding = true
    await TestRenderer.act(async () => {
      finishPermission('granted')
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mocks.draftState.reset).not.toHaveBeenCalled()
    expect(mocks.queryClient.setQueryData).not.toHaveBeenCalled()
  })

  it('applies, clears the draft, and marks the profile onboarded on a 2xx', async () => {
    await renderFlush()

    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)
    expect(mocks.draftState.reset).toHaveBeenCalledTimes(1)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledTimes(4)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: habitKeys.all })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: goalKeys.all })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: gamificationKeys.all,
    })
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: profileKeys.all })

    const call = mocks.queryClient.setQueryData.mock.calls[0]
    if (!call) throw new Error('expected setQueryData to be called')
    const updater = call[1] as (old: Profile | undefined) => Profile | undefined
    const patched = updater({ hasCompletedOnboarding: false } as Profile)
    expect(patched?.hasCompletedOnboarding).toBe(true)
  })

  it('registers a deferred signed-out permission before clearing the draft', async () => {
    mocks.draftState.pushPermissionGranted = true

    await renderFlush()

    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(true, expect.any(Function))
    expect(mocks.draftState.reset).toHaveBeenCalledTimes(1)
  })

  it('finishes after the push provider rerenders during deferred registration', async () => {
    mocks.draftState.pushPermissionGranted = true
    let resolvePermission!: (outcome: 'granted') => void
    mocks.requestPermissionOutcome.mockReturnValue(new Promise((resolve) => { resolvePermission = resolve }))

    function Harness({ providerVersion }: Readonly<{ providerVersion: number }>) {
      useOnboardingFlush()
      return React.createElement('ProviderVersion', { providerVersion })
    }

    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Harness providerVersion={1} />)
      await Promise.resolve()
    })
    expect(mocks.requestPermissionOutcome).toHaveBeenCalledWith(true, expect.any(Function))
    mocks.draftState.reset.mockClear()
    mocks.queryClient.invalidateQueries.mockClear()

    await TestRenderer.act(async () => {
      tree.update(<Harness providerVersion={2} />)
      await Promise.resolve()
    })
    await TestRenderer.act(async () => {
      resolvePermission('granted')
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(mocks.draftState.reset).toHaveBeenCalledTimes(1)
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledTimes(4)
  })

  it('retains the draft and marks a deferred registration failure', async () => {
    mocks.draftState.pushPermissionGranted = true
    mocks.requestPermissionOutcome.mockResolvedValue('failed')

    await renderFlush()

    expect(mocks.draftState.markPushRegistrationFailed).toHaveBeenCalledTimes(1)
    expect(mocks.draftState.reset).not.toHaveBeenCalled()
  })

  it('retains the draft and reports the error when the apply fails', async () => {
    mocks.applyOnboarding.mockRejectedValueOnce(new Error('network'))

    await renderFlush()

    expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)
    expect(mocks.draftState.reset).not.toHaveBeenCalled()
    expect(mocks.queryClient.setQueryData).not.toHaveBeenCalled()
    expect(mocks.captureError).toHaveBeenCalledTimes(1)
  })

  it('says that the first habit is not saved, and sends it again after a short wait', async () => {
    vi.useFakeTimers()
    try {
      mocks.applyOnboarding.mockRejectedValueOnce(new Error('network'))
      await renderFlush()
      expect(mocks.applyOnboarding).toHaveBeenCalledTimes(1)
      expect(useAppToastStore.getState().currentToast?.toast.message).toBeTruthy()

      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(5000) })

      expect(mocks.applyOnboarding).toHaveBeenCalledTimes(2)
      expect(mocks.draftState.reset).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing when the account has already completed onboarding', async () => {
    mocks.profile.hasCompletedOnboarding = true

    await renderFlush()

    expect(mocks.applyOnboarding).not.toHaveBeenCalled()
    expect(mocks.draftState.reset).not.toHaveBeenCalled()
  })

  it('does nothing when there are no pending answers', async () => {
    mocks.draftState.pending = false

    await renderFlush()

    expect(mocks.applyOnboarding).not.toHaveBeenCalled()
    expect(mocks.draftState.reset).not.toHaveBeenCalled()
  })

  it('does nothing before hydration completes', async () => {
    mocks.draftState._hasHydrated = false

    await renderFlush()

    expect(mocks.applyOnboarding).not.toHaveBeenCalled()
  })
})
