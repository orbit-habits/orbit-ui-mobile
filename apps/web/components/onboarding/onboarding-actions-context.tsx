'use client'

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { completeOnboardingOrQueue } from '@/hooks/use-onboarding-completion-queue'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import {
  buildOnboardingHabitUpdateData,
  createBufferedOnboardingActions,
  createOnboardingActionsContextReaders,
  type OnboardingActions,
  type OnboardingActionsContextValue,
} from '@orbit/shared/hooks'
import { profileKeys } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { getOnboardingLoginUrl } from '@/lib/onboarding-login-route'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { getHeldAccountId } from '@/stores/auth-store'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { getAccountGeneration } from '@/lib/session-epoch'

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
  return (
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
  const loginUrl = getOnboardingLoginUrl(useSearchParams().toString(), true)
  return useMemo(
    () =>
      createBufferedOnboardingActions(
        () => useOnboardingDraftStore.getState(),
        () => router.push(loginUrl),
        true,
      ),
    [loginUrl, router],
  )
}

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
          data: buildOnboardingHabitUpdateData(input),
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
