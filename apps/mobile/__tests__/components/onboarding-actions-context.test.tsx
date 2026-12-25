import { advanceAccountGeneration } from '@/lib/session-epoch'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OnboardingActions } from '@/components/onboarding/onboarding-actions-context'
import {
  OnboardingActionsProvider,
  useBufferOnboardingActions,
  useLiveOnboardingActions,
  useOnboardingActions,
  useOnboardingIsLive,
} from '@/components/onboarding/onboarding-actions-context'
import { setAccountId } from '@/lib/account-scope'
import type { Profile } from '@orbit/shared/types/profile'

const TestRenderer = require('react-test-renderer')

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  draftState: {
    bufferHabit: vi.fn(() => 2),
    markOnboardingLocallyDone: vi.fn(),
  },
  createHabitMutateAsync: vi.fn(() => Promise.resolve({ id: 'server-id' })),
  updateHabitMutateAsync: vi.fn(() => Promise.resolve(undefined)),
  performQueuedApiMutation: vi.fn(() => Promise.resolve(undefined)),
  setQueryData: vi.fn(),
}))

vi.mock('expo-router', () => ({
  useRouter: () => ({ replace: mocks.replace }),
}))

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: mocks.setQueryData }),
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: () => new Promise(() => undefined) },
}))

vi.mock('@/stores/onboarding-draft-store', () => {
  const store = (selector: (state: typeof mocks.draftState) => unknown) =>
    selector(mocks.draftState)
  store.getState = () => mocks.draftState
  return { useOnboardingDraftStore: store }
})


vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({ mutateAsync: mocks.createHabitMutateAsync }) }
})

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({ mutateAsync: mocks.updateHabitMutateAsync }) }
})

vi.mock('@/lib/queued-api-mutation', () => ({
  performQueuedApiMutation: mocks.performQueuedApiMutation,
}))

function captureActions(useActions: () => OnboardingActions): OnboardingActions {
  const captured: { current: OnboardingActions | null } = { current: null }

  function Harness() {
    captured.current = useActions()
    return null
  }

  TestRenderer.act(() => {
    TestRenderer.create(<Harness />)
  })

  if (!captured.current) throw new Error('actions not captured')
  return captured.current
}

describe('onboarding action provider factories', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('buffers answers in pre-auth mode', async () => {
    const actions = captureActions(useBufferOnboardingActions)

    const created = await actions.createHabit({ title: 'Read' })
    expect(created).toEqual({ id: '2', title: 'Read' })
    expect(mocks.draftState.bufferHabit).toHaveBeenCalledWith({ title: 'Read' })

    await actions.finishOnboarding()
    expect(mocks.draftState.markOnboardingLocallyDone).toHaveBeenCalledTimes(1)
    expect(mocks.replace).toHaveBeenCalledWith('/login?from=onboarding')
  })

  it('writes through live server state in post-auth mode', async () => {
    const actions = captureActions(useLiveOnboardingActions)

    const created = await actions.createHabit({ title: 'Run' })
    expect(mocks.createHabitMutateAsync).toHaveBeenCalledWith({ title: 'Run' })
    expect(created).toEqual({ id: 'server-id', title: 'Run' })
  })

  it('passes the pending timezone dependency only to an onboarding habit save', async () => {
    const actions = captureActions(useLiveOnboardingActions)

    await actions.createHabit({ title: 'Run' }, 'offline-account-timezone:timezone-1')
    expect(mocks.createHabitMutateAsync).toHaveBeenCalledWith({
      title: 'Run', __offlineDependsOn: ['offline-account-timezone:timezone-1'],
    })

    await actions.updateHabit('server-id', { title: 'Run' }, 'offline-account-timezone:timezone-1')
    expect(mocks.updateHabitMutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      habitId: 'server-id', dependsOn: ['offline-account-timezone:timezone-1'],
    }))
  })

  it('completes onboarding and patches the cached profile in live mode', async () => {
    const actions = captureActions(useLiveOnboardingActions)

    await actions.finishOnboarding()

    expect(mocks.performQueuedApiMutation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'completeOnboarding' }),
    )
    expect(mocks.replace).toHaveBeenCalledWith('/(tabs)')

    const updater = mocks.setQueryData.mock.calls.at(-1)?.[1] as (
      old: Profile | undefined,
    ) => Profile | undefined
    const existing = { hasCompletedOnboarding: false } as unknown as Profile
    expect(updater(existing)?.hasCompletedOnboarding).toBe(true)
    expect(updater(undefined)).toBeUndefined()
  })

  it('drops completion after the account changes while its mutation is pending', async () => {
    let release!: () => void
    mocks.performQueuedApiMutation.mockImplementationOnce(() => new Promise<undefined>((resolve) => { release = () => resolve(undefined) }))
    const actions = captureActions(useLiveOnboardingActions)
    const completion = actions.finishOnboarding()
    advanceAccountGeneration()
    release()
    await completion
    expect(mocks.setQueryData).not.toHaveBeenCalled()
    expect(mocks.replace).not.toHaveBeenCalled()
  })

  it('keeps onboarding open when completion cannot be queued', async () => {
    mocks.performQueuedApiMutation.mockRejectedValueOnce(new Error('offline'))
    const actions = captureActions(useLiveOnboardingActions)

    await expect(actions.finishOnboarding()).rejects.toThrow('offline')

    expect(mocks.replace).not.toHaveBeenCalled()
  })
})

const stubActions: OnboardingActions = {
  createHabit: vi.fn(() => Promise.resolve({ id: '1', title: 'x' })),
  updateHabit: vi.fn(() => Promise.resolve()),
  deferPushRegistration: vi.fn(),
  recordCompletion: vi.fn(() => Promise.resolve()),
  finishOnboarding: vi.fn(() => Promise.resolve()),
}

describe('OnboardingActionsProvider', () => {
  it('exposes the actions and live flag to consumers', () => {
    const captured = {
      actions: null as OnboardingActions | null,
      live: false,
    }

    function Child() {
      captured.actions = useOnboardingActions()
      captured.live = useOnboardingIsLive()
      return null
    }

    TestRenderer.act(() => {
      TestRenderer.create(
        <OnboardingActionsProvider actions={stubActions} isLive>
          <Child />
        </OnboardingActionsProvider>,
      )
    })

    expect(captured.actions).toBe(stubActions)
    expect(captured.live).toBe(true)
  })

  it('holds the live flow until the device mark is read', () => {
    setAccountId('account-unread')
    const Flow = vi.fn(() => null)
    TestRenderer.act(() => {
      TestRenderer.create(
        <OnboardingActionsProvider actions={stubActions} isLive>
          <Flow />
        </OnboardingActionsProvider>,
      )
    })
    expect(Flow).not.toHaveBeenCalled()
    setAccountId(null)
  })

  it('throws when the action hooks are used outside the provider', () => {
    function Orphan() {
      useOnboardingActions()
      return null
    }

    expect(() => {
      TestRenderer.act(() => {
        TestRenderer.create(<Orphan />)
      })
    }).toThrow('useOnboardingActions must be used within an OnboardingActionsProvider')
  })
})
