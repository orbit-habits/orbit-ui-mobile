import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { holdAccount, replaceAccountWith, resetAuthStore } from '@/__tests__/support/account-change'
import { getHeldAccountId } from '@/stores/auth-store'

const pushMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useSearchParams: () => new URLSearchParams(),
}))

const mocks = vi.hoisted(() => ({
  createHabit: vi.fn(),
  completeOnboarding: vi.fn(),
  setQueryData: vi.fn(),
  showPersistentError: vi.fn(),
}))

vi.mock('@/hooks/use-app-toast', () => ({
  useAppToast: () => ({ showPersistentError: mocks.showPersistentError }),
}))

vi.mock('@/hooks/use-habits', () => ({
  useCreateHabit: () => ({ mutateAsync: mocks.createHabit }),
  useUpdateHabit: () => ({ mutateAsync: vi.fn() }),
}))

vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({ mutateAsync: mocks.createHabit }) }
})

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/lib/actions/profile', () => ({
  completeOnboarding: (...args: unknown[]) => mocks.completeOnboarding(...args),
}))

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>('@tanstack/react-query')
  return { ...actual, useQueryClient: () => ({ setQueryData: mocks.setQueryData }) }
})

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}))

import {
  useBufferOnboardingActions,
  useLiveOnboardingActions,
  useOnboardingActions,
  useOnboardingIsLive,
  OnboardingActionsProvider,
  type OnboardingActions,
} from '@/components/onboarding/onboarding-actions-context'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

describe('buffer onboarding actions', () => {
  beforeEach(() => {
    pushMock.mockReset()
    useOnboardingDraftStore.getState().reset()
  })

  it('buffers a created habit into the draft store and returns its index id', async () => {
    const { result } = renderHook(() => useBufferOnboardingActions())

    const created = await result.current.createHabit({
      title: 'Read',
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
    })

    expect(created).toEqual({ id: '0', title: 'Read' })
    expect(useOnboardingDraftStore.getState().habits).toHaveLength(1)
  })

  it('marks the draft done and routes to signup on finish', async () => {
    const { result } = renderHook(() => useBufferOnboardingActions())

    await result.current.finishOnboarding()

    expect(useOnboardingDraftStore.getState().onboardingLocallyDone).toBe(true)
    expect(pushMock).toHaveBeenCalledWith('/login?from=onboarding')
  })
})

describe('live onboarding actions', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn())
    await resetAuthStore()
    pushMock.mockReset()
    Object.values(mocks).forEach((fn) => fn.mockReset())
    mocks.createHabit.mockResolvedValue({ id: 'h-1' })
    mocks.completeOnboarding.mockResolvedValue(undefined)
  })

  it('creates a habit and returns the server id with the input title', async () => {
    const { result } = renderHook(() => useLiveOnboardingActions())
    const created = await result.current.createHabit({ title: 'Meditate', frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(mocks.createHabit).toHaveBeenCalledWith({ title: 'Meditate', frequencyUnit: 'Day', frequencyQuantity: 1 })
    expect(created).toEqual({ id: 'h-1', title: 'Meditate' })
  })

  it('records account completion without leaving the source or replacing its profile', async () => {
    holdAccount('user-1')
    const { result } = renderHook(() => useLiveOnboardingActions())
    await result.current.recordCompletion()
    expect(mocks.completeOnboarding).toHaveBeenCalledWith('user-1')
    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('keeps onboarding open when online completion fails', async () => {
    mocks.completeOnboarding.mockRejectedValue(new Error('unavailable'))
    const { result } = renderHook(() => useLiveOnboardingActions())
    await expect(result.current.finishOnboarding()).rejects.toThrow('unavailable')
    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('queues offline completion for the held account and enters the app', async () => {
    holdAccount('user-1')
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const { result } = renderHook(() => useLiveOnboardingActions())
    await result.current.finishOnboarding()
    expect(mocks.completeOnboarding).not.toHaveBeenCalled()
    expect(localStorage.getItem('orbit_onboarding_completion_pending:user-1')).toBe('1')
    expect(pushMock).toHaveBeenCalledWith('/')
    online.mockRestore()
    localStorage.clear()
  })

  it('keeps onboarding open when the account switch guard refuses completion', async () => {
    mocks.completeOnboarding.mockRejectedValue({ code: 'ACCOUNT_CHANGED', status: 409 })
    const { result } = renderHook(() => useLiveOnboardingActions())

    await expect(result.current.finishOnboarding()).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })

    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
    expect(mocks.showPersistentError).toHaveBeenCalledWith('errors.api.accountChanged', 'errorScreen.reload')
  })

  it('does not finish the previous account onboarding in the next account cache', async () => {
    holdAccount('user-1')
    vi.stubGlobal('fetch', vi.fn())
    let finishCompletion!: () => void
    mocks.completeOnboarding.mockImplementationOnce(() => new Promise<void>((resolve) => {
      finishCompletion = resolve
    }))
    const { result } = renderHook(() => useLiveOnboardingActions())
    let finishing!: Promise<void>
    act(() => { finishing = result.current.finishOnboarding() })

    await replaceAccountWith('user-2')
    await act(async () => {
      finishCompletion()
      await expect(finishing).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' })
    })

    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()

  })

  it('rechecks the account after the recording continuation settles', async () => {
    holdAccount('user-1')
    mocks.completeOnboarding.mockImplementationOnce(() => {
      queueMicrotask(() => queueMicrotask(() => queueMicrotask(() => holdAccount('user-2'))))
      return Promise.resolve()
    })
    const { result } = renderHook(() => useLiveOnboardingActions())
    await act(async () => { await result.current.finishOnboarding() })
    expect(getHeldAccountId()).toBe('user-2')
    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(pushMock).not.toHaveBeenCalled()
  })
})

describe('onboarding actions context provider', () => {
  const actions = { finishOnboarding: vi.fn() } as unknown as OnboardingActions

  it('throws when a consumer is used outside the provider', () => {
    expect(() => renderHook(() => useOnboardingActions())).toThrow(
      'useOnboardingActions must be used within an OnboardingActionsProvider',
    )
  })

  it('exposes the actions and live flag to consumers', () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <OnboardingActionsProvider actions={actions} isLive={false}>
        {children}
      </OnboardingActionsProvider>
    )
    const { result } = renderHook(
      () => ({
        actions: useOnboardingActions(),
        isLive: useOnboardingIsLive(),
      }),
      { wrapper },
    )
    expect(result.current.actions).toBe(actions)
    expect(result.current.isLive).toBe(false)
  })
})
