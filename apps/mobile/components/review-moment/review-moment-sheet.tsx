import { useEffect, useId, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  canPromptEngagement,
  hasOpenPromptBlockingOverlay,
  parseReviewMomentKey,
  type ReviewMomentKey,
} from '@orbit/shared/stores'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptMoment } from '@/components/pro/prompt-moment'
import { useProfile } from '@/hooks/use-profile'
import { useReviewReminder } from '@/hooks/use-review-reminder'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useUIStore } from '@/stores/ui-store'

import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { getStoreName } from '@orbit/shared/utils/store-name'

/**
 * The review moment: presents once the armed review prompt's celebration has fully settled, with copy
 * referencing the streak or level that triggered it. It is a prompt sheet with Orbit in Feliz and no Orbit line.
 */
export function ReviewMomentSheet({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const { profile } = useProfile()
  const { isEligible, dismiss, requestReview } = useReviewReminder(profile)
  const armedPrompt = useEngagementPromptStore((s) => s.armedPrompt)
  const markEngagementPrompted = useEngagementPromptStore((s) => s.markEngagementPrompted)
  const clearArmedMilestone = useEngagementPromptStore((s) => s.clearArmedMilestone)
  const celebrationInFlight = useUIStore(
    (s) => s.activeCelebration !== null || s.queuedCelebrations.length > 0,
  )
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const armedKey = armedPrompt?.kind === 'review' ? armedPrompt.milestoneKey : null

  const [visibleKey, setVisibleKey] = useState<string | null>(null)
  const { sheetRef, closeSheet } = useSheetHost()
  const [isRequesting, setIsRequesting] = useState(false)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wasVisibleRef = useRef(false)
  useEffect(() => {
    if (visibleKey) wasVisibleRef.current = true
    else if (wasVisibleRef.current) {
      wasVisibleRef.current = false
      unregisterOpenOverlay(promptId)
    }
  }, [visibleKey, promptId, unregisterOpenOverlay])
  useEffect(() => () => unregisterOpenOverlay(promptId), [promptId, unregisterOpenOverlay])

  useEffect(() => {
    if (suppressed || visibleKey || !armedKey || celebrationInFlight || anotherOverlayOpen) return

    if (
      !parseReviewMomentKey(armedKey) ||
      !isEligible ||
      !canPromptEngagement(
        useEngagementPromptStore.getState(),
        armedKey,
        new Date().toISOString(),
      )
    ) {
      clearArmedMilestone()
      return
    }

    settleTimerRef.current = setTimeout(() => {
      if (!useUIStore.getState().tryReservePromptOverlay(promptId)) return
      markEngagementPrompted(armedKey, new Date().toISOString())
      setVisibleKey(armedKey)
    }, SETTLE_DELAY_MS)

    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    }
  }, [
    suppressed,
    armedKey,
    celebrationInFlight,
    anotherOverlayOpen,
    promptId,
    clearArmedMilestone,
    isEligible,
    markEngagementPrompted,
    visibleKey,
  ])

  useEffect(() => {
    if (!suppressed || visibleKey === null) return
    const hide = () => setVisibleKey(null)
    closeSheet(hide, hide)
  }, [suppressed, visibleKey, closeSheet])

  const store = getStoreName(Platform.OS)
  const variant: ReviewMomentKey | null = visibleKey
    ? parseReviewMomentKey(visibleKey)
    : null
  const title = variant?.kind === 'streak'
    ? t('reviewMoment.streakTitle', { count: variant.value })
    : variant?.kind === 'level'
      ? t('reviewMoment.levelTitle', { level: variant.value })
      : ''

  function hideAndSnooze() {
    setVisibleKey(null)
    dismiss()
  }

  function requestSnooze() {
    closeSheet()
  }

  async function rate() {
    setIsRequesting(true)
    try {
      await requestReview()
    } finally {
      setIsRequesting(false)
      closeSheet(() => setVisibleKey(null))
    }
  }

  return (
    variant !== null ? (<PromptMoment
      scene={{ act: 'hello', options: { target: 'sky', size: 1.25, fy: 0.96 } }}
      ref={sheetRef}
      onClose={hideAndSnooze}
      title={title}
      sentence={variant.kind === 'streak'
        ? t('reviewMoment.streakBody', { count: variant.value, store })
        : t('reviewMoment.levelBody', { level: variant.value, store })}
      primaryLabel={t('reviewMoment.cta')}
      onPrimary={() => void rate()}
      primaryBusy={isRequesting}
      secondaryLabel={t('reviewMoment.notNow')}
      onSecondary={requestSnooze}
    />) : null
  )
}
