import { getAccountGeneration } from '@/lib/session-epoch'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import {
  buildOnboardingHabitUpdateData,
  createBufferedOnboardingActions,
  createOnboardingActionsContextReaders,
  type OnboardingActions,
  type OnboardingActionsContextValue,
} from '@orbit/shared/hooks'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'

export type { OnboardingActions }

const OnboardingActionsContext = createContext<OnboardingActionsContextValue | null>(null)

export function OnboardingActionsProvider({
  actions,
  isLive,
  children,
}: Readonly<{
  actions: OnboardingActions
  isLive: boolean
  children: ReactNode
}>) {
  const value = useMemo(() => ({ actions, isLive }), [actions, isLive])
  const pendingPro = useOnboardingProPending()
  return isLive && pendingPro === undefined ? null : (
    <OnboardingActionsContext.Provider value={value}>
      {children}
    </OnboardingActionsContext.Provider>
  )
}

export const { useOnboardingActions, useOnboardingIsLive } = createOnboardingActionsContextReaders(
  OnboardingActionsContext,
  useContext,
)

export function useBufferOnboardingActions(): OnboardingActions {
  const router = useRouter()
  return useMemo<OnboardingActions>(
    () =>
      createBufferedOnboardingActions(
        () => useOnboardingDraftStore.getState(),
        () => router.replace('/login?from=onboarding'),
        false,
      ),
    [router],
  )
}

async function recordCompletion(): Promise<void> {
  await performQueuedApiMutation({ type: 'completeOnboarding', scope: 'profile', endpoint: API.profile.onboarding, method: 'PUT', payload: undefined, dedupeKey: 'profile-onboarding-complete' })
}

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
          data: buildOnboardingHabitUpdateData(input),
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
