import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { API } from '@orbit/shared/api'
import { MARKETING_CONSENT_MILESTONE_KEY, hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'
import { useProfile } from '@/hooks/use-profile'
import { performQueuedApiMutation } from '@/lib/queued-api-mutation'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'

import { SETTLE_DELAY_MS } from '@orbit/shared/utils'

/**
 * One-time LGPD-lawful marketing-email consent nudge. Shows once onboarding is complete, the
 * armed slot holds a consent prompt, and no celebration is in flight — deliberately skipping
 * the shared 14-day cooldown while still recording the prompt so other prompts treat it as
 * recent.
 */
export function MarketingConsentPrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const { profile, patchProfile, invalidate } = useProfile()
  const armedPrompt = useEngagementPromptStore((s) => s.armedPrompt)
  const markEngagementPrompted = useEngagementPromptStore(
    (s) => s.markEngagementPrompted,
  )
  const celebrationInFlight = useUIStore(
    (s) => s.activeCelebration !== null || s.queuedCelebrations.length > 0,
  )
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const isArmed = armedPrompt?.kind === 'consent'
  const [visible, setVisible] = useState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const settleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wasVisibleRef = useRef(false)
  useEffect(() => {
    if (visible) wasVisibleRef.current = true
    else if (wasVisibleRef.current) {
      wasVisibleRef.current = false
      unregisterOpenOverlay(promptId)
    }
  }, [visible, promptId, unregisterOpenOverlay])
  useEffect(() => () => unregisterOpenOverlay(promptId), [promptId, unregisterOpenOverlay])

  const mutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean) =>
      performQueuedApiMutation({
        type: 'setMarketingConsent',
        scope: 'profile',
        endpoint: API.profile.marketingConsent,
        method: 'PUT',
        payload: { enabled },
        dedupeKey: 'profile-marketing-consent',
      }),
    onMutate: (enabled) => {
      const previous = profile?.marketingEmailConsent ?? null
      patchProfile({ marketingEmailConsent: enabled })
      return { previous }
    },
    onError: (
      _err: unknown,
      _enabled: boolean,
      context: { previous?: boolean | null } | undefined,
    ) => {
      patchProfile({ marketingEmailConsent: context?.previous ?? null })
    },
    onSettled: () => {
      invalidate()
    },
  })

  useEffect(() => {
    if (suppressed || visible || !isArmed || celebrationInFlight || anotherOverlayOpen) return

    settleTimerRef.current = setTimeout(() => {
      if (!useUIStore.getState().tryReservePromptOverlay(promptId)) return
      markEngagementPrompted(
        MARKETING_CONSENT_MILESTONE_KEY,
        new Date().toISOString(),
      )
      setVisible(true)
    }, SETTLE_DELAY_MS)

    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    }
  }, [suppressed, isArmed, celebrationInFlight, anotherOverlayOpen, visible, markEngagementPrompted, promptId])

  useEffect(() => {
    if (!suppressed || !visible) return
    const hide = () => setVisible(false)
    closeSheet(hide, hide)
  }, [suppressed, visible, closeSheet])

  function answer(enabled: boolean) {
    closeSheet(() => {
      setVisible(false)
      mutation.mutate(enabled)
    })
  }

  return (
    visible ? (<PromptMoment
      scene={{ act: 'mail', options: { target: 'sky', way: 'in', size: 1 } }}
      ref={sheetRef}
      onClose={() => setVisible(false)}
      title={t('marketingConsent.prompt.title')}
      sentence={t('marketingConsent.prompt.body')}
      primaryLabel={t('marketingConsent.prompt.accept')}
      onPrimary={() => answer(true)}
      secondaryLabel={t('marketingConsent.prompt.decline')}
      onSecondary={() => answer(false)}
    />) : null
  )
}

