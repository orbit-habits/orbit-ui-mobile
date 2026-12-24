import { useCallback, useEffect, useId, useState } from 'react'
import { usePathname, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { useProfile } from '@/hooks/use-profile'
import { useFlag } from '@/hooks/use-flag'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useSheetPresence } from '@/components/ui/sheet-presence'
import { useUIStore } from '@/stores/ui-store'
import { useAccountId } from '@/lib/account-scope'

/** The calendar-import prompt: the prompt sheet with a filled import action and a ghost Later action. */
export function CalendarImportPrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  const { profile, invalidate } = useProfile()
  const guidedFlows = useFlag('orbit_guided_flows')
  const accountId = useAccountId()
  const [dismissal, setDismissal] = useState<{ accountId: string | null } | null>(null)
  const dismissed = dismissal !== null && dismissal.accountId === accountId
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const sheetMounted = useUIStore((state) => state.openOverlayIds.includes(promptId))
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const shouldShow = !suppressed && Boolean(
    profile?.hasCompletedOnboarding &&
      !profile.hasImportedCalendar &&
      pathname !== '/calendar' &&
      !dismissed,
  )
  const { mounted, sheetKey, sheetRef, closeSheet } = useSheetPresence(sheetMounted && shouldShow)

  const dismissPrompt = useCallback(async () => {
    setDismissal({ accountId })

    try {
      await performQueuedApiMutation({
        type: 'dismissCalendarPrompt',
        scope: 'calendar',
        endpoint: API.calendar.dismiss,
        method: 'PUT',
        payload: undefined,
        dedupeKey: 'calendar-dismiss-prompt',
      })
    } catch {
      // WHY: A failed save leaves the server flag false, so a later app start offers this prompt again: https://github.com/thomasluizon/orbit-tickets/issues/2704
    } finally {
      invalidate()
    }
  }, [accountId, invalidate])

  const handleImport = useCallback(() => {
    closeSheet(() => {
      unregisterOpenOverlay(promptId)
      void dismissPrompt()
      router.push('/calendar?import=1')
    })
  }, [closeSheet, dismissPrompt, promptId, router, unregisterOpenOverlay])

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
      void dismissPrompt()
    })

  return (
    <PromptMoment
      scene={{ act: 'chain', options: { target: 'sky', state: 'join', size: 0.85 } }}
      key={sheetKey}
      ref={sheetRef}
      onClose={() => {
        unregisterOpenOverlay(promptId)
        void dismissPrompt()
      }}
      title={t(guidedFlows ? 'onboarding.wizard.calendarQuestion' : 'onboarding.wizard.calendarTitle')}
      sentence={t('onboarding.wizard.calendarDescription')}
      primaryLabel={t('onboarding.wizard.calendarButton')}
      onPrimary={handleImport}
      secondaryLabel={t('common.later')}
      onSecondary={dismissAfterClose}
    />
  )
}
