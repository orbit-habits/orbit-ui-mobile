import { useEffect, useId, useRef, useState } from 'react'
import { Platform } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { referralKeys } from '@orbit/shared/query'
import { REFERRAL_REWARD_COPY_KEYS, selectReferralReward , SETTLE_DELAY_MS } from '@orbit/shared/utils'
import type { ReferralPresentationDashboard } from '@orbit/shared/types/referral'
import {
  canPromptReferral,
  hasOpenPromptBlockingOverlay,
  parseReferralMilestoneKey,
} from '@orbit/shared/stores'
import { ReferralDrawer } from '@/components/referral/referral-drawer'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { useReferralPromptStore } from '@/stores/referral-prompt-store'
import { useUIStore } from '@/stores/ui-store'


/** One-shot milestone nudge that hands off to the referral drawer. */
export function ReferralPrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  'use no memo' // WHY: React Compiler would cache a query cache read, so it would not see new data. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const armedPrompt = useReferralPromptStore((state) => state.armedPrompt)
  const markEngagementPrompted = useReferralPromptStore(
    (state) => state.markEngagementPrompted,
  )
  const clearArmedMilestone = useReferralPromptStore(
    (state) => state.clearArmedMilestone,
  )
  const celebrationInFlight = useUIStore(
    (state) => state.activeCelebration !== null || state.queuedCelebrations.length > 0,
  )
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)

  const armedMilestoneKey =
    armedPrompt?.kind === 'referral' ? armedPrompt.milestoneKey : null
  const [visibleKey, setVisibleKey] = useState<string | null>(null)
  const { sheetRef, closeSheet } = useSheetHost()
  const [showDrawer, setShowDrawer] = useState(false)
  if (suppressed && showDrawer) setShowDrawer(false)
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
    if (suppressed || visibleKey || !armedMilestoneKey || celebrationInFlight || anotherOverlayOpen) return

    if (
      !canPromptReferral(
        useReferralPromptStore.getState(),
        armedMilestoneKey,
        new Date().toISOString(),
      )
    ) {
      clearArmedMilestone()
      return
    }

    settleTimerRef.current = setTimeout(() => {
      if (!useUIStore.getState().tryReservePromptOverlay(promptId)) return
      markEngagementPrompted(armedMilestoneKey, new Date().toISOString())
      setVisibleKey(armedMilestoneKey)
    }, SETTLE_DELAY_MS)

    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    }
  }, [
    suppressed,
    armedMilestoneKey,
    celebrationInFlight,
    anotherOverlayOpen,
    promptId,
    visibleKey,
    markEngagementPrompted,
    clearArmedMilestone,
  ])

  useEffect(() => {
    if (!suppressed || visibleKey === null) return
    const hide = () => setVisibleKey(null)
    closeSheet(hide, hide)
  }, [suppressed, visibleKey, closeSheet])

  const milestone = visibleKey ? parseReferralMilestoneKey(visibleKey) : null
  const cached = queryClient.getQueryData<ReferralPresentationDashboard>(referralKeys.all)
  const reward = selectReferralReward(cached?.stats, Platform.OS !== 'ios')
  const title = milestone?.kind === 'level'
    ? t('referral.prompt.levelTitle', { level: milestone.value })
    : t('referral.prompt.streakTitle', { count: milestone?.value ?? 0 })
  const body = t(REFERRAL_REWARD_COPY_KEYS[reward.kind].rewardKey, reward.values)

  function openDrawer() {
    closeSheet(() => {
      setVisibleKey(null)
      setShowDrawer(true)
    })
  }

  return (
    <>
      {visibleKey !== null ? (
        <PromptSheet
          ref={sheetRef}
          key={visibleKey}
          onClose={() => setVisibleKey(null)}
          orbitState="feliz"
          title={title}
          sentence={body}
          primaryLabel={t('referral.prompt.cta')}
          onPrimary={openDrawer}
          secondaryLabel={t('referral.prompt.later')}
          onSecondary={() => closeSheet()}
        />
      ) : null}
      <ReferralDrawer open={showDrawer} onClose={() => setShowDrawer(false)} />
    </>
  )
}

