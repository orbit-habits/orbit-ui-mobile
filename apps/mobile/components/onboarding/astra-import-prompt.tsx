import { useCallback, useEffect, useId, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { CHAT_DRAFT_STORAGE_KEY } from '@orbit/shared/hooks'
import { useProfile } from '@/hooks/use-profile'
import { useOnboardingDraftStore } from '@/stores/onboarding-draft-store'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useSheetPresence } from '@/components/ui/sheet-presence'
import { useUIStore } from '@/stores/ui-store'
import { useAccountId } from '@/lib/account-scope'

/**
 * One-time-per-account post-login "Import from another app?" sheet. Gated on the
 * additive `hasSeenImportPrompt` profile flag and made collision-safe against the
 * calendar-import prompt. The CTA seeds the chat draft and opens the conversation with Orbit; "Not now"
 * marks the account as having seen the prompt.
 */
export function AstraImportPrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const pathname = usePathname()
  const { profile, patchProfile } = useProfile()
  const accountId = useAccountId()
  const [dismissal, setDismissal] = useState<{ accountId: string | null } | null>(null)
  const dismissed = dismissal !== null && dismissal.accountId === accountId
  const pendingOnboardingAnswers = useOnboardingDraftStore((s) =>
    s.hasPendingAnswers(),
  )
  const astraConversationOpen = useUIStore((state) => state.astraConversationOpen)
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const sheetMounted = useUIStore((state) => state.openOverlayIds.includes(promptId))
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const calendarPromptWouldShow = Boolean(
    profile?.hasCompletedOnboarding &&
      !profile.hasImportedCalendar,
  )

  const shouldShow = !suppressed && Boolean(
    profile?.hasCompletedOnboarding &&
      !profile.hasSeenImportPrompt &&
      !calendarPromptWouldShow &&
      !pendingOnboardingAnswers &&
      !astraConversationOpen &&
      pathname !== '/calendar' &&
      !dismissed,
  )
  const { mounted, sheetKey, sheetRef, closeSheet } = useSheetPresence(sheetMounted && shouldShow)

  const markSeen = useCallback(async () => {
    setDismissal({ accountId })
    patchProfile({ hasSeenImportPrompt: true })

    try {
      await performQueuedApiMutation({
        type: 'dismissImportPrompt',
        scope: 'profile',
        endpoint: API.profile.importPromptDismiss,
        method: 'PUT',
        payload: undefined,
        dedupeKey: 'profile-import-prompt-dismiss',
      })
    } catch {
      // WHY: A failed save leaves the server flag false, so a later app start can offer this prompt again: https://github.com/thomasluizon/orbit-tickets/issues/2704
    }
  }, [accountId, patchProfile])

  const handleImport = useCallback(async () => {
    await AsyncStorage.setItem(
      CHAT_DRAFT_STORAGE_KEY,
      t('onboarding.flow.meetAstra.importPrompt'),
    )
    closeSheet(() => {
      unregisterOpenOverlay(promptId)
      void markSeen()
      useUIStore.getState().setAstraConversationOpen(true)
    })
  }, [closeSheet, markSeen, promptId, t, unregisterOpenOverlay])

  useEffect(() => {
    if (!shouldShow) {
      if (sheetMounted) unregisterOpenOverlay(promptId)
      return
    }
    if (!sheetMounted && !anotherOverlayOpen) useUIStore.getState().tryReservePromptOverlay(promptId)
  }, [anotherOverlayOpen, promptId, sheetMounted, shouldShow, unregisterOpenOverlay])
  useEffect(() => {
    return () => unregisterOpenOverlay(promptId)
  }, [promptId, unregisterOpenOverlay])

  if (!mounted) return null

  const dismissAfterClose = () =>
    closeSheet(() => {
      unregisterOpenOverlay(promptId)
      void markSeen()
    })

  return (
    <PromptMoment
      scene={{ act: 'lift', options: { target: 'sky', name: 'book', thing: 1.4, size: 0.9 } }}
      key={sheetKey}
      ref={sheetRef}
      onClose={() => {
        unregisterOpenOverlay(promptId)
        void markSeen()
      }}
      title={t('onboarding.wizard.importTitle')}
      sentence={t('onboarding.wizard.importDescription')}
      primaryLabel={t('onboarding.wizard.importButton')}
      onPrimary={() => void handleImport()}
      secondaryLabel={t('onboarding.wizard.importNotNow')}
      onSecondary={dismissAfterClose}
    />
  )
}
