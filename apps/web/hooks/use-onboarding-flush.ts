'use client'

import { firstSession } from '@/lib/first-session'
import { firstSessionApplyResult, firstSessionFailure } from '@orbit/shared/utils/first-session'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import * as Sentry from '@sentry/nextjs'
import { useQueryClient } from '@tanstack/react-query'
import { habitKeys, goalKeys, profileKeys, gamificationKeys, refetchHabitLists } from '@orbit/shared/query'
import { onboardingSendRetryDelay } from '@orbit/shared/utils/onboarding-send-retry'
import { applyOnboarding } from '@/lib/actions/onboarding'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration, getSessionEpoch } from '@/lib/session-epoch'
import { reportsAccountChanged } from '@/app/actions/action-result'
import { useAppToast } from '@/hooks/use-app-toast'
import { useProfile } from '@/hooks/use-profile'
import {
  useOnboardingDraftStore,
  useOnboardingDraftHydrated,
  useOnboardingHasPendingAnswers,
} from '@/stores/onboarding-draft-store'

function useSendAgain(failures: number, sendAgain: () => void) {
  useEffect(() => {
    if (failures === 0) return
    const timer = globalThis.setTimeout(sendAgain, onboardingSendRetryDelay(failures))
    const onVisible = () => { if (document.visibilityState === 'visible') sendAgain() }
    globalThis.addEventListener('online', sendAgain)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      globalThis.clearTimeout(timer)
      globalThis.removeEventListener('online', sendAgain)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [failures, sendAgain])
}

/**
 * Flushes buffered pre-auth onboarding answers to the server after authentication, but only
 * for an account that has not yet completed onboarding. On any 2xx the local draft is
 * cleared and the profile is marked onboarded; on failure the draft is retained, the person
 * is told once, and the answers go again after a wait or as soon as the app is back.
 */
export function useOnboardingFlush(): void {
  const t = useTranslations()
  const { showError, showPersistentError } = useAppToast()
  const queryClient = useQueryClient()
  const { profile, patchProfile } = useProfile()
  const hydrated = useOnboardingDraftHydrated()
  const hasPendingAnswers = useOnboardingHasPendingAnswers()
  const pushPermissionGranted = useOnboardingDraftStore((state) => state.pushPermissionGranted)
  const pushRegistrationFailed = useOnboardingDraftStore((state) => state.pushRegistrationFailed)
  const runningRef = useRef(false)
  const [retryGeneration, setRetryGeneration] = useState(0)
  const [failures, setFailures] = useState(0)
  const toldRef = useRef(false)
  const failedAttemptRef = useRef<number | null>(null)
  const sendAgain = useCallback(() => {
    if (!runningRef.current) setRetryGeneration((generation) => generation + 1)
  }, [])

  const shouldFlush =
    hydrated && hasPendingAnswers && !pushRegistrationFailed && !!profile && !profile.hasCompletedOnboarding

  useEffect(() => {
    if (!hydrated || !profile) return
    if (profile.hasCompletedOnboarding) void firstSession?.save('existing_account')
    else if (!hasPendingAnswers) void firstSession?.save('no_draft')
  }, [hydrated, hasPendingAnswers, profile])

  useSendAgain(shouldFlush ? failures : 0, sendAgain)
  useEffect(() => {
    if (failures === 0) toldRef.current = false
    if (failures === 0 || toldRef.current) return
    toldRef.current = true
    showError(t('onboarding.flow.sendFailed'))
  }, [failures, showError, t])

  useEffect(() => {
    if (!shouldFlush) failedAttemptRef.current = null
    if (!shouldFlush || runningRef.current || failedAttemptRef.current === retryGeneration) return

    runningRef.current = true
    const store = useOnboardingDraftStore.getState()
    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()
    const sessionEpoch = getSessionEpoch()
    const stillCurrent = () => getHeldAccountId() === intendedAccountId
      && getAccountGeneration() === accountGeneration
      && getSessionEpoch() === sessionEpoch

    let onboardingApplied = false
    void applyOnboarding(store.buildApplyPayload(), accountIntentWithOrigin(intendedAccountId))
      .then(async (result) => {
        if (!stillCurrent()) return
        onboardingApplied = true
        void firstSession?.save(firstSessionApplyResult(result.applied))
        if (pushPermissionGranted) {
          // WHY: only an onboarding with push allowed needs the push code here, so the layout of every page, Today included, loads it then and not before, https://github.com/orbit-habits/orbit-tickets/issues/3160
          const { subscribeToPushNotifications } = await import('@/hooks/use-push-notification-preferences')
          const push = await subscribeToPushNotifications()
          if (push.status !== 'registered') throw new Error('Failed to register deferred push subscription')
        }
        if (!stillCurrent()) return
        if (intendedAccountId !== null) setOnboardingProPending(intendedAccountId, true)
        if (!stillCurrent()) return
        store.reset()
        setFailures(0)
        if (!stillCurrent()) return
        patchProfile({ hasCompletedOnboarding: true })
        void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
        void queryClient.invalidateQueries({ queryKey: goalKeys.all })
        void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
        void queryClient.invalidateQueries({ queryKey: profileKeys.all })
      })
      .catch((error: unknown) => {
        if (reportsAccountChanged(error)) {
          showPersistentError(t('errors.api.accountChanged'), t('errorScreen.reload'))
          return
        }
        if (!stillCurrent()) return
        if (onboardingApplied && pushPermissionGranted) store.markPushRegistrationFailed()
        else if (!onboardingApplied) {
          void firstSession?.save(firstSessionFailure(error))
          failedAttemptRef.current = retryGeneration
          setFailures((count) => count + 1)
        }
        Sentry.captureException(error)
      })
      .finally(() => {
        runningRef.current = false
        if (!stillCurrent()) {
          setFailures(0)
          setRetryGeneration((generation) => generation + 1)
        }
      })
  }, [patchProfile, pushPermissionGranted, queryClient, retryGeneration, shouldFlush, showPersistentError, t])
}
