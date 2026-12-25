'use client'

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { completeOnboardingOrQueue } from '@/hooks/use-onboarding-completion-queue'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { profileKeys } from '@orbit/shared/query'
import type { CreateHabitRequest } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { getOnboardingLoginUrl } from '@/lib/onboarding-login-route'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { getHeldAccountId } from '@/stores/auth-store'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'

import { getAccountGeneration } from '@/lib/session-epoch'

/** Canonical mode-blind action surface consumed by every onboarding step. */
export interface OnboardingActions {
  createHabit: (input: CreateHabitRequest) => Promise<{ id: string; title: string }>
  updateHabit: (habitId: string, input: CreateHabitRequest) => Promise<void>
  deferPushRegistration: () => void
  recordCompletion: () => Promise<void>
  /** Leaves the introduction. `recorded` says that the end is already saved, so the exit sends no second request. */
  finishOnboarding: (recorded?: boolean) => Promise<void>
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
    }),
    [createHabit, queryClient, recordCompletion, router, updateHabit],
  )
}
