'use client'

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { completeOnboardingOrQueue } from '@/hooks/use-onboarding-completion-queue'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { formatAPIDate } from '@orbit/shared/utils'
import { profileKeys, resetAccountQueries } from '@orbit/shared/query'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks'
import type { BulkHabitItem, CreateHabitRequest } from '@orbit/shared/types/habit'
import type { CreateGoalRequest } from '@orbit/shared/types/goal'
import type { Profile } from '@orbit/shared/types/profile'
import type { OnboardingWeekStartDay } from '@orbit/shared/stores'
import { getOnboardingLoginUrl } from '@/lib/onboarding-login-route'
import { buildConversationEntryHref } from '@/lib/conversation-entry-query'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { useCreateGoal } from '@/hooks/use-goals'
import {
  updateWeekStartDay as updateWeekStartDayAction,
} from '@/lib/actions/profile'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'

import { getAccountGeneration } from '@/lib/session-epoch'

/** Canonical mode-blind action surface consumed by every onboarding step. */
export interface OnboardingActions {
  createHabit: (input: CreateHabitRequest) => Promise<{ id: string; title: string }>
  updateHabit: (habitId: string, input: CreateHabitRequest) => Promise<void>
  createHabitsBulk: (items: BulkHabitItem[]) => Promise<void>
  logHabit: (habitId: string) => Promise<void>
  createGoal: (input: CreateGoalRequest) => Promise<void>
  setWeekStartDay: (day: OnboardingWeekStartDay) => Promise<void>
  deferPushRegistration: () => void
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

/** Provides the active onboarding action surface (pre-auth buffering or post-auth live). */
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
  return (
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

/** The active onboarding action surface for the current mode. */
export function useOnboardingActions(): OnboardingActions {
  return useOnboardingActionsContext().actions
}

/** Whether onboarding is running post-auth (live). False in the pre-auth buffering flow. */
export function useOnboardingIsLive(): boolean {
  return useOnboardingActionsContext().isLive
}

/** Pre-auth actions: buffer every answer into the local draft store, then route to signup. */
export function useBufferOnboardingActions(): OnboardingActions {
  const router = useRouter()
  const loginUrl = getOnboardingLoginUrl(useSearchParams().toString(), true)

  return useMemo(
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
      logHabit: (habitId) => {
        useOnboardingDraftStore.getState().bufferFirstLog(Number(habitId), formatAPIDate(new Date()))
        return Promise.resolve()
      },
      createGoal: (input) => { useOnboardingDraftStore.getState().bufferGoal(input); return Promise.resolve() },
      setWeekStartDay: (day) => { useOnboardingDraftStore.getState().bufferWeekStartDay(day); return Promise.resolve() },
      deferPushRegistration: () => useOnboardingDraftStore.getState().markPushPermissionGranted(),
      recordCompletion: () => {
        useOnboardingDraftStore.getState().markOnboardingLocallyDone()
        return Promise.resolve()
      },
      finishOnboarding: () => {
        useOnboardingDraftStore.getState().markOnboardingLocallyDone()
        router.push(loginUrl)
        return Promise.resolve()
      },
    }),
    [loginUrl, router],
  )
}

/** Post-auth actions for the retained overlay: today's live TanStack + Server-Action behavior. */
export function useLiveOnboardingActions(): OnboardingActions {
  const router = useRouter()
  const queryClient = useQueryClient()
  const t = useTranslations()
  const { showPersistentError } = useAppToast()
  const createHabit = useCreateHabit()
  const updateHabit = useUpdateHabit()
  const bulkCreateHabits = useBulkCreateHabits()
  const logHabit = useLogHabit()
  const createGoal = useCreateGoal()

  const recordCompletion = useCallback(async () => {
    const intendedAccountId = getHeldAccountId()

    const accountGeneration = getAccountGeneration()
    try {
      await completeOnboardingOrQueue(intendedAccountId)
    } catch (error) {
      if (reportsAccountChanged(error)) showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
      throw error
    }
    if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
      showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
      throw Object.assign(new Error('Account changed'), { code: 'ACCOUNT_CHANGED', status: 409 })
    }
  }, [showPersistentError, t])

  return useMemo(
    () => ({
      createHabit: async (input) => {
        const result = await createHabit.mutateAsync(input)
        return { id: result.id, title: input.title }
      },
      updateHabit: async (habitId, input) => {
        await updateHabit.mutateAsync({
          habitId,
          data: { ...input, isBadHabit: false, isGeneral: input.isGeneral ?? false, isFlexible: input.isFlexible ?? false, dueTime: input.dueTime ?? null },
        })
      },
      createHabitsBulk: async (items) => { await bulkCreateHabits.mutateAsync({ habits: items }) },
      logHabit: async (habitId) => { await logHabit.mutateAsync({ habitId, intent: 'log' }) },
      createGoal: async (input) => { await createGoal.mutateAsync(input) },
      setWeekStartDay: async (day) => {
        const intendedAccountId = getHeldAccountId()
        const accountGeneration = getAccountGeneration()
        queryClient.setQueryData<Profile>(profileKeys.detail(), (old) => old ? { ...old, weekStartDay: day } : old)
        try {
          await updateWeekStartDayAction({ weekStartDay: day }, intendedAccountId)
          if (getHeldAccountId() === intendedAccountId && getAccountGeneration() === accountGeneration) {
            void queryClient.invalidateQueries({ queryKey: profileKeys.all })
          }
        } catch (error) {
          if (reportsAccountChanged(error)) {
            if (getHeldAccountId() === intendedAccountId && getAccountGeneration() === accountGeneration) {
              void resetAccountQueries(queryClient, useAuthStore.getState().isAuthenticated ? 'signed-in' : 'signed-out')
            }
            showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
          }
          throw error

        }
      },
      deferPushRegistration: () => undefined,
      recordCompletion,
      finishOnboarding: async (recorded = false) => {
        const intendedAccountId = getHeldAccountId()
        const accountGeneration = getAccountGeneration()
        if (!recorded) await recordCompletion()
        if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) return
        queryClient.setQueryData<Profile>(profileKeys.detail(), (old) =>
          old ? { ...old, hasCompletedOnboarding: true } : old,
        )
        router.push('/')
      },
      onImport: () => {
        if ('localStorage' in globalThis) {
          globalThis.localStorage.setItem(
            CHAT_DRAFT_STORAGE_KEY,
            t('onboarding.flow.meetAstra.importPrompt'),
          )
        }
        router.push(buildConversationEntryHref('open'))
      },
    }),
    [bulkCreateHabits, createGoal, createHabit, logHabit, queryClient, recordCompletion, router, showPersistentError, t, updateHabit],
  )
}
