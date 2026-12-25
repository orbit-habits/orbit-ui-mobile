import { getAccountGeneration } from '@/lib/session-epoch'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import type { CreateHabitRequest } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

/**
 * The mode-blind action surface the onboarding step components call. The pre-auth
 * route host supplies a store-buffering implementation; the retained post-auth overlay
 * supplies live TanStack/profile mutations.
 */
export interface OnboardingActions {
  createHabit: (input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<{ id: string; title: string }>
  updateHabit: (habitId: string, input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<void>
  deferPushRegistration: () => void
  /** Saves the end of the introduction and keeps the person on the step in view. */
  recordCompletion: () => Promise<void>
  /** Leaves the introduction. `recorded` says that the end is already saved, so the exit sends no second request. */
  finishOnboarding: (recorded?: boolean) => Promise<void>
}

interface OnboardingActionsContextValue {
  actions: OnboardingActions
  isLive: boolean
}

const OnboardingActionsContext = createContext<OnboardingActionsContextValue | null>(null)

/**
 * Provides the active onboarding action set (pre-auth buffering or post-auth live) to the steps below.
 * The live flow keeps its first step, so it mounts only after the device mark of the trial step is read.
 */
export function OnboardingActionsProvider({
  actions,
  isLive,
  children,
}: Readonly<{
  actions: OnboardingActions
  isLive: boolean
  children: ReactNode
}>) {
  const value = useMemo(
    () => ({ actions, isLive }),
    [actions, isLive],
  )
  const pendingPro = useOnboardingProPending()
  return isLive && pendingPro === undefined ? null : (
    <OnboardingActionsContext.Provider value={value}>
      {children}
    </OnboardingActionsContext.Provider>
  )
}

function useOnboardingActionsContext(): OnboardingActionsContextValue {
  const value = useContext(OnboardingActionsContext)
  if (!value) {
    throw new Error('useOnboardingActions must be used within an OnboardingActionsProvider')
  }
  return value
}

/** Reads the onboarding actions from context; throws when used outside the provider. */
export function useOnboardingActions(): OnboardingActions {
  return useOnboardingActionsContext().actions
}

/** Whether onboarding is running post-auth (live). False in the pre-auth buffering flow. */
export function useOnboardingIsLive(): boolean {
  return useOnboardingActionsContext().isLive
}

/** Pre-auth factory: every answer is buffered into the persisted draft store; signup is the terminal step. */
export function useBufferOnboardingActions(): OnboardingActions {
  const router = useRouter()

  return useMemo<OnboardingActions>(
    () => ({
      createHabit: (input) => {
        const index = useOnboardingDraftStore.getState().bufferHabit(input)
        return Promise.resolve({ id: String(index), title: input.title })
      },
      updateHabit: (habitId, input) => {
        useOnboardingDraftStore.getState().replaceHabit(Number(habitId), input)
        return Promise.resolve()
      },
      deferPushRegistration: () => useOnboardingDraftStore.getState().markPushPermissionGranted(),
      recordCompletion: () => Promise.resolve(),
      finishOnboarding: () => {
        useOnboardingDraftStore.getState().markOnboardingLocallyDone()
        router.replace('/login?from=onboarding')
        return Promise.resolve()
      },
    }),
    [router],
  )
}

async function recordCompletion(): Promise<void> {
  await performQueuedApiMutation({ type: 'completeOnboarding', scope: 'profile', endpoint: API.profile.onboarding, method: 'PUT', payload: undefined, dedupeKey: 'profile-onboarding-complete' })
}

/** Post-auth factory: the retained overlay path, writing straight through to the live server state. */
export function useLiveOnboardingActions(): OnboardingActions {
  const router = useRouter()
  const queryClient = useQueryClient()
  const createHabit = useCreateHabit()
  const updateHabit = useUpdateHabit()

  return useMemo<OnboardingActions>(
    () => ({
      createHabit: async (input, accountTimezoneDependency) => {
        const created = await createHabit.mutateAsync(accountTimezoneDependency
          ? { ...input, __offlineDependsOn: [accountTimezoneDependency] } : input)
        return { id: created.id, title: input.title }
      },
      updateHabit: async (habitId, input, accountTimezoneDependency) => {
        await updateHabit.mutateAsync({
          habitId,
          data: { ...input, isBadHabit: false, isGeneral: input.isGeneral ?? false, isFlexible: input.isFlexible ?? false, dueTime: input.dueTime ?? null },
          ...(accountTimezoneDependency ? { dependsOn: [accountTimezoneDependency] } : {}),
        })
      },
      deferPushRegistration: () => undefined,
      recordCompletion,
      finishOnboarding: async (recorded = false) => {
        const generation = getAccountGeneration()
        if (!recorded) await recordCompletion()
        if (getAccountGeneration() !== generation) return
        queryClient.setQueryData<Profile>(profileKeys.detail(), (old) =>
          old ? { ...old, hasCompletedOnboarding: true } : old,
        )
        router.replace('/(tabs)')
      },
    }),
    [createHabit, queryClient, router, updateHabit],
  )
}
