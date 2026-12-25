import { getAccountGeneration } from '@/lib/session-epoch'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { profileKeys } from '@orbit/shared/query'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks'
import { formatAPIDate } from '@orbit/shared/utils'
import type { BulkHabitItem, CreateHabitRequest } from '@orbit/shared/types/habit'
import type { CreateGoalRequest } from '@orbit/shared/types/goal'
import type { Profile } from '@orbit/shared/types/profile'
import type { OnboardingWeekStartDay } from '@orbit/shared/stores'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useCreateGoal } from '@/hooks/use-goals'
import { useProfile } from '@/hooks/use-profile'
import { useOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useUIStore } from '@/stores/ui-store'

/**
 * The mode-blind action surface the onboarding step components call. The pre-auth
 * route host supplies a store-buffering implementation; the retained post-auth overlay
 * supplies live TanStack/profile mutations. `onImport` is omitted pre-auth.
 */
export interface OnboardingActions {
  createHabit: (input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<{ id: string; title: string }>
  updateHabit: (habitId: string, input: CreateHabitRequest, accountTimezoneDependency?: string) => Promise<void>
  createHabitsBulk: (items: BulkHabitItem[]) => Promise<void>
  logHabit: (habitId: string) => Promise<void>
  createGoal: (input: CreateGoalRequest) => Promise<void>
  setWeekStartDay: (day: OnboardingWeekStartDay) => Promise<void>
  deferPushRegistration: () => void
  /** Saves the end of the introduction and keeps the person on the step in view. */
  recordCompletion: () => Promise<void>
  /** Leaves the introduction. `recorded` says that the end is already saved, so the exit sends no second request. */
  finishOnboarding: (recorded?: boolean) => Promise<void>
  onImport?: () => void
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
      createHabitsBulk: (items) => {
        const store = useOnboardingDraftStore.getState()
        for (const item of items) store.bufferHabit({
          title: item.title,
          ...(item.emoji != null ? { emoji: item.emoji } : {}),
          ...(item.frequencyUnit != null ? { frequencyUnit: item.frequencyUnit } : {}),
          ...(item.frequencyQuantity != null ? { frequencyQuantity: item.frequencyQuantity } : {}),
          ...(item.isGeneral != null ? { isGeneral: item.isGeneral } : {}),
        })
        return Promise.resolve()
      },
      logHabit: (habitId) => { useOnboardingDraftStore.getState().bufferFirstLog(Number(habitId), formatAPIDate(new Date())); return Promise.resolve() },
      createGoal: (input) => { useOnboardingDraftStore.getState().bufferGoal(input); return Promise.resolve() },
      setWeekStartDay: (day) => { useOnboardingDraftStore.getState().bufferWeekStartDay(day); return Promise.resolve() },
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
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const createHabit = useCreateHabit()
  const updateHabit = useUpdateHabit()
  const bulkCreateHabits = useBulkCreateHabits()
  const logHabit = useLogHabit()
  const createGoal = useCreateGoal()
  const { patchProfile } = useProfile()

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
      createHabitsBulk: async (items) => { await bulkCreateHabits.mutateAsync({ habits: items }) },
      logHabit: async (habitId) => { await logHabit.mutateAsync({ habitId, intent: 'log' }) },
      createGoal: async (input) => { await createGoal.mutateAsync(input) },
      setWeekStartDay: async (day) => {
        const generation = getAccountGeneration()
        const isCurrent = () => getAccountGeneration() === generation
        await performQueuedApiMutation({ type: 'setWeekStartDay', scope: 'profile', endpoint: API.profile.weekStartDay, method: 'PUT', payload: { weekStartDay: day }, dedupeKey: 'onboarding-week-start-day', isCurrent })
        if (!isCurrent()) return
        patchProfile({ weekStartDay: day })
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
      onImport: () => {
        void (async () => {
          await AsyncStorage.setItem(
            CHAT_DRAFT_STORAGE_KEY,
            t('onboarding.flow.meetAstra.importPrompt'),
          )
          useUIStore.getState().setAstraConversationOpen(true)
          router.replace('/(tabs)')
        })()
      },
    }),
    [
      createHabit,
      bulkCreateHabits,
      createGoal,
      logHabit,
      patchProfile,
      queryClient,
      router,
      t,
      updateHabit,
    ],
  )
}
