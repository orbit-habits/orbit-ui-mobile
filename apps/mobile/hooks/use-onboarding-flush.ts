import { firstSession } from '@/lib/first-session'
import { firstSessionApplyResult, firstSessionFailure } from '@orbit/shared/utils/first-session'
import { setOnboardingProPending } from '@/hooks/use-onboarding-pro-pending'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import NetInfo from '@react-native-community/netinfo'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { habitKeys, goalKeys, profileKeys, gamificationKeys, refetchHabitLists } from '@orbit/shared/query'
import type { Profile } from '@orbit/shared/types/profile'
import { useAuthStore } from '@/stores/auth-store'
import {
  useOnboardingDraftStore,
  useOnboardingDraftHydrated,
} from '@/stores/onboarding-draft-store'
import { onboardingSendRetryDelay } from '@orbit/shared/utils/onboarding-send-retry'
import { useAppToast } from '@/hooks/use-app-toast'
import { useApplyOnboarding } from '@/hooks/use-apply-onboarding'
import { useProfile } from '@/hooks/use-profile'
import { usePushNotifications } from '@/hooks/use-push-notifications'
import { captureError } from '@/lib/sentry'
import { getAccountId } from '@/lib/account-scope'
import { getAccountGeneration, getSessionEpoch } from '@/lib/session-epoch'

function useSendAgain(failures: number, sendAgain: () => void) {
  useEffect(() => {
    if (failures === 0) return
    const timer = setTimeout(sendAgain, onboardingSendRetryDelay(failures))
    let wasOffline = false
    const stopNetwork = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false
      if (online && wasOffline) sendAgain()
      wasOffline = !online
    })
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') sendAgain() })
    return () => {
      clearTimeout(timer)
      stopNetwork()
      appState.remove()
    }
  }, [failures, sendAgain])
}

/**
 * After a successful auth whose account has not yet onboarded, flushes buffered onboarding
 * answers to the idempotent apply endpoint. Concurrent runs are guarded so a single flush is
 * in flight at a time. A failed send is told once, and the answers go again after a wait or as
 * soon as the app is back.
 */
export function useOnboardingFlush(): void {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const hasHydrated = useOnboardingDraftHydrated()
  const pendingAnswers = useOnboardingDraftStore((s) => s.hasPendingAnswers())
  const { profile } = useProfile()
  const queryClient = useQueryClient()
  const applyOnboarding = useApplyOnboarding()
  const { requestPermissionOutcome } = usePushNotifications()
  const pushPermissionGranted = useOnboardingDraftStore((state) => state.pushPermissionGranted)
  const pushRegistrationFailed = useOnboardingDraftStore((state) => state.pushRegistrationFailed)
  const runningRef = useRef(false)
  const [retryGeneration, setRetryGeneration] = useState(0)
  const [failures, setFailures] = useState(0)
  const toldRef = useRef(false)
  const failedAttemptRef = useRef<number | null>(null)
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const sendAgain = useCallback(() => {
    if (!runningRef.current) setRetryGeneration((generation) => generation + 1)
  }, [])

  const shouldFlush =
    isAuthenticated &&
    hasHydrated &&
    pendingAnswers &&
    !pushRegistrationFailed &&
    !!profile &&
    !profile.hasCompletedOnboarding

  useEffect(() => {
    if (!hasHydrated || !profile || !isAuthenticated) return
    if (profile.hasCompletedOnboarding) void firstSession?.save('existing_account')
    else if (!pendingAnswers) void firstSession?.save('no_draft')
  }, [hasHydrated, pendingAnswers, profile, isAuthenticated])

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
    const intendedAccountId = getAccountId()
    const accountGeneration = getAccountGeneration()
    const sessionEpoch = getSessionEpoch()
    const stillCurrent = () => getAccountId() === intendedAccountId
      && getAccountGeneration() === accountGeneration
      && getSessionEpoch() === sessionEpoch

    let cancelled = false

    async function flush() {
      let onboardingApplied = false
      try {
        const result = await applyOnboarding(stillCurrent)
        if (!stillCurrent()) return
        onboardingApplied = true
        void firstSession?.save(firstSessionApplyResult(result.applied))
        if (pushPermissionGranted) {
          const outcome = await requestPermissionOutcome(true, stillCurrent)
          if (outcome !== 'granted') throw new Error('Failed to register deferred push subscription')
        }
        if (cancelled || !stillCurrent()) return
        if (intendedAccountId !== null) await setOnboardingProPending(intendedAccountId, true)
        if (!stillCurrent()) return
        useOnboardingDraftStore.getState().reset()
        setFailures(0)
        if (!stillCurrent()) return
        queryClient.setQueryData<Profile>(profileKeys.detail(), (old) =>
          old ? { ...old, hasCompletedOnboarding: true } : old,
        )
        void refetchHabitLists(queryClient, { queryKey: habitKeys.all })
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: goalKeys.all }),
          queryClient.invalidateQueries({ queryKey: gamificationKeys.all }),
          queryClient.invalidateQueries({ queryKey: profileKeys.all }),
        ])
      } catch (error) {
        if (!stillCurrent()) return
        if (!onboardingApplied) {
          void firstSession?.save(firstSessionFailure(error))
          failedAttemptRef.current = retryGeneration
          setFailures((count) => count + 1)
        } else if (pushPermissionGranted) useOnboardingDraftStore.getState().markPushRegistrationFailed()
        captureError(error)
      } finally {
        runningRef.current = false
        if (!stillCurrent()) {
          setFailures(0)
          setRetryGeneration((generation) => generation + 1)
        }
      }
    }

    void flush()

    return () => {
      cancelled = true
    }
  }, [applyOnboarding, pushPermissionGranted, queryClient, requestPermissionOutcome, retryGeneration, shouldFlush])
}
