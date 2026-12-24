import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { gamificationKeys, referralKeys } from '@orbit/shared/query'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import type { ReferralDashboard } from '@orbit/shared/types/referral'
import { canPromptEngagement, hasOpenPromptBlockingOverlay, parseMilestoneShareKey } from '@orbit/shared/stores'
import { buildReferralUrl, SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptMoment } from '@/components/pro/prompt-moment'

import { useShareCard } from '@/hooks/use-share-card'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import {
  MilestoneShareCard,
  type MilestoneShareVariant,
} from '@/components/milestone-share/milestone-share-card'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-card-preview'


function resolveVariant(
  milestoneKey: string,
  profile: GamificationProfile | undefined,
): MilestoneShareVariant | null {
  const parsed = parseMilestoneShareKey(milestoneKey)
  if (!parsed) return null
  if (parsed.kind === 'streak') return { kind: 'streak', streak: parsed.value }

  const achievement = profile?.achievements.find((item) => item.id === parsed.achievementId)
  if (!achievement) return null
  return {
    kind: 'achievement',
    achievementId: achievement.id,
    iconKey: achievement.iconKey,
    rarity: achievement.rarity,
  }
}

/**
 * Curated milestone share nudge: shows a branded card once no celebration is in flight and the shared re-prompt guard allows it, then hands off to the native share sheet.
 * It is a moment: it leaves the screen while a celebration shows and returns after it, so a view holds one live Orbit.
 */
export function MilestoneSharePrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  'use no memo' // WHY: React Compiler would cache a query cache read, so it would not see new data. https://react.dev/reference/react-compiler/directives/use-no-memo
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const armedPrompt = useEngagementPromptStore((s) => s.armedPrompt)
  const markEngagementPrompted = useEngagementPromptStore((s) => s.markEngagementPrompted)
  const clearArmedMilestone = useEngagementPromptStore((s) => s.clearArmedMilestone)
  const celebrationInFlight = useUIStore(
    (s) => s.activeCelebration !== null || s.queuedCelebrations.length > 0,
  )
  const anotherOverlayOpen = useUIStore(hasOpenPromptBlockingOverlay)
  const promptId = useId()
  const unregisterOpenOverlay = useUIStore((state) => state.unregisterOpenOverlay)
  const { shareRef, isSharing, hasError, share } = useShareCard()

  const armedKey = armedPrompt?.kind === 'milestone-share' ? armedPrompt.milestoneKey : null

  const [shown, setShown] = useState<MilestoneShareVariant | null>(null)
  const { sheetRef, closeSheet } = useSheetHost()
  const settleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wasVisibleRef = useRef(false)
  useEffect(() => {
    if (shown) wasVisibleRef.current = true
    else if (wasVisibleRef.current) {
      wasVisibleRef.current = false
      unregisterOpenOverlay(promptId)
    }
  }, [shown, promptId, unregisterOpenOverlay])
  useEffect(() => () => unregisterOpenOverlay(promptId), [promptId, unregisterOpenOverlay])

  useEffect(() => {
    if (suppressed || shown || !armedKey || celebrationInFlight || anotherOverlayOpen) return

    const profile = queryClient.getQueryData<GamificationProfile>(gamificationKeys.profile())
    const variant = resolveVariant(armedKey, profile)
    if (
      !variant ||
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
      setShown(variant)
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
    shown,
    queryClient,
    markEngagementPrompted,
    clearArmedMilestone,
  ])

  useEffect(() => {
    if (!suppressed || shown === null) return
    const hide = () => setShown(null)
    closeSheet(hide, hide)
  }, [suppressed, shown, closeSheet])

  const cachedReferral = queryClient.getQueryData<ReferralDashboard>(referralKeys.all)
  const referralUrl = buildReferralUrl(cachedReferral?.code, APP_LINK_ORIGIN)

  function dismiss() {
    closeSheet(() => setShown(null))
  }

  if (shown === null) return null

  const card = <MilestoneShareCard ref={shareRef} variant={shown} referralUrl={referralUrl} />
  const shareMilestone = () =>
    void share({
      shareTitle: t('milestoneShare.shareTitle'),
      shareText: t('milestoneShare.shareText'),
      url: referralUrl,
    })
  const actionProps = { primaryLabel: t('milestoneShare.share'), onPrimary: shareMilestone, primaryBusy: isSharing, secondaryLabel: t('milestoneShare.later'), onSecondary: dismiss }

  if (celebrationInFlight) return null

  return (
    <PromptMoment
      ref={sheetRef}
      scene={{ act: 'hello', options: { target: 'sky', size: 1.2, fy: 0.96 } }}
      onClose={() => setShown(null)}
      title={t('milestoneShare.title')}
      sentence={t('milestoneShare.body')}
      sentenceError={hasError ? t('milestoneShare.shareError') : undefined}
      {...actionProps}
    >
      <MilestoneCardPreview>{card}</MilestoneCardPreview>
    </PromptMoment>
  )
}
