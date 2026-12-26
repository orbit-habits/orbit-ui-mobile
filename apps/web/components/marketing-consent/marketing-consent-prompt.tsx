'use client'

import { useEffect, useId, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { MARKETING_CONSENT_MILESTONE_KEY, hasOpenPromptBlockingOverlay } from '@orbit/shared/stores'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import { useProfile } from '@/hooks/use-profile'
import { updateMarketingConsent } from '@/lib/actions/profile'
import { useAccountScopedMutation } from '@/hooks/use-account-scoped-mutation'

import { SETTLE_DELAY_MS } from '@orbit/shared/utils'

/**
 * One-time LGPD-lawful marketing-email consent nudge. Shows once onboarding is complete, the
 * armed slot holds a consent prompt, and no celebration is in flight — deliberately skipping
 * the shared 14-day cooldown while still recording the prompt so other prompts treat it as
 * recent.
 */
export function MarketingConsentPrompt() {
  const t = useTranslations()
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
  const [visible, setVisible] = useAccountScopedState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const settleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const retiredPromptRef = useRef<typeof armedPrompt>(null)
  const wasVisibleRef = useRef(false)
  useEffect(() => {
    if (visible) wasVisibleRef.current = true
    else if (wasVisibleRef.current) {
      wasVisibleRef.current = false
      unregisterOpenOverlay(promptId)
    }
  }, [visible, promptId, unregisterOpenOverlay])
  useEffect(() => () => unregisterOpenOverlay(promptId), [promptId, unregisterOpenOverlay])
  useResetOnAccountChange(() => {
    clearTimeout(settleTimerRef.current)
    retiredPromptRef.current = armedPrompt
  })

  const mutation = useAccountScopedMutation({
    mutationFn: (enabled: boolean, intendedAccountId) =>
      updateMarketingConsent({ enabled }, intendedAccountId),
    onMutate: (enabled) => {
      const accountGeneration = getAccountGeneration()
      const previous = profile?.marketingEmailConsent ?? null
      patchProfile({ marketingEmailConsent: enabled })
      return { previous, accountGeneration }
    },
    onError: (_error, _enabled, context) => {
      if (context?.accountGeneration !== getAccountGeneration()) return
      patchProfile({ marketingEmailConsent: context.previous })
    },
    onSettled: (_data, _error, _enabled, context) => {
      if (context?.accountGeneration !== getAccountGeneration()) return
      invalidate()
    },
  })

  useEffect(() => {
    if (visible || !isArmed || celebrationInFlight || anotherOverlayOpen || armedPrompt === retiredPromptRef.current) return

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
  }, [armedPrompt, celebrationInFlight, anotherOverlayOpen, isArmed, markEngagementPrompted, promptId, setVisible, visible])

  function answer(enabled: boolean) {
    const accountGeneration = getAccountGeneration()
    closeSheet(() => {
      if (getAccountGeneration() !== accountGeneration) return
      setVisible(false)
      mutation.mutate(enabled)
    })
  }

  return (
    visible ? (<PromptMoment
      ref={sheetRef}
      scene={{ act: 'mail', options: { target: 'sky', way: 'in', size: 1 } }}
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
