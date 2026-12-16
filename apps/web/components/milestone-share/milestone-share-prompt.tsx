'use client'

import { PillButton } from '@/components/ui/pill-button'

import { useEffect, useId, useRef } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { gamificationKeys, referralKeys } from '@orbit/shared/query'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import type { ReferralDashboard } from '@orbit/shared/types/referral'
import { canPromptEngagement, hasOpenPromptBlockingOverlay, parseMilestoneShareKey } from '@orbit/shared/stores'
import { buildReferralUrl } from '@orbit/shared/utils'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptSheet } from '@/components/ui/prompt-sheet'

import { PromptQuietAction } from '@/components/ui/prompt-quiet-action'
import { ActionRow } from '@/components/ui/action-row'
import { useShareCard } from '@/hooks/use-share-card'
import type { ShareCardQrHandle } from '@/components/share/share-card-qr'
import { getPublicOrigin } from '@/lib/public-origin'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useFlag } from '@/hooks/use-flag'
import { useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import type { MilestoneShareVariant } from '@/components/milestone-share/milestone-share-card'
import { MilestoneShareDialog } from '@/components/milestone-share/milestone-share-dialog'

import { SETTLE_DELAY_MS } from '@orbit/shared/utils'

const MilestoneShareCard = dynamic(
  () => import('@/components/milestone-share/milestone-share-card').then((module) => module.MilestoneShareCard),
  { loading: () => null },
)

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
 * Curated milestone share nudge: shows a branded card once no celebration is in flight and the shared re-prompt guard allows it, then hands off to native share/download.
 * Under `orbit_guided_flows` it is a centred dialog. That dialog leaves the screen while a celebration shows and returns after it, so a view holds one live Orbit.
 */
export function MilestoneSharePrompt() {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
  const { sheetRef, closeSheet } = useSheetHost()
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
  const cachedReferral = queryClient.getQueryData<ReferralDashboard>(referralKeys.all)
  const referralUrl = buildReferralUrl(cachedReferral?.code, getPublicOrigin())
  const qrRef = useRef<ShareCardQrHandle>(null)
  const { captureRef, isSharing, hasError, canShareFiles, share, download, resetFeedback, reportCaptureError } = useShareCard(referralUrl ? qrRef : undefined)

  const armedKey = armedPrompt?.kind === 'milestone-share' ? armedPrompt.milestoneKey : null

  const [shown, setShown] = useAccountScopedState<MilestoneShareVariant | null>(null)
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
  const retiredPromptRef = useRef<typeof armedPrompt>(null)
  useResetOnAccountChange(() => {
    clearTimeout(settleTimerRef.current)
    retiredPromptRef.current = armedPrompt
  })

  useEffect(() => {
    if (shown || !armedKey || celebrationInFlight || anotherOverlayOpen || armedPrompt === retiredPromptRef.current) return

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
    armedPrompt,
    armedKey,
    celebrationInFlight,
    anotherOverlayOpen,
    promptId,
    shown,
    queryClient,
    markEngagementPrompted,
    clearArmedMilestone,
    setShown,
  ])


  function dismiss() {
    resetFeedback()
    closeSheet(() => setShown(null))
  }

  function handleShare() {
    void share({
      shareTitle: t('milestoneShare.shareTitle'),
      shareText: t('milestoneShare.shareText'),
      url: referralUrl,
    })
  }

  if (shown === null) return null

  const card = <MilestoneShareCard key={referralUrl ? 'referral' : 'plain'} ref={captureRef} qrRef={referralUrl ? qrRef : undefined} onQrError={reportCaptureError} variant={shown} referralUrl={referralUrl} />
  const notice = hasError ? (
    <p
      role="alert"
      className="m-0 w-full"
      style={{
        textAlign: 'center',
        fontSize: 14, color: 'var(--status-bad-text)',
      }}
    >
      {t('milestoneShare.shareError')}
    </p>
  ) : null
  const actions = (
    <>
      {notice}
      <ActionRow>
        <PromptQuietAction onClick={dismiss}>
          {t('milestoneShare.later')}
        </PromptQuietAction>
        <PillButton size="sm" variant={canShareFiles ? 'ghost' : 'primary'} loading={isSharing} disabled={isSharing} onClick={() => void download()}>{t('milestoneShare.download')}</PillButton>
        {canShareFiles && (
          <PillButton size="sm" loading={isSharing} disabled={isSharing} onClick={handleShare}>{t('milestoneShare.share')}</PillButton>
        )}
      </ActionRow>
    </>
  )

  if (guided) return celebrationInFlight ? null : <MilestoneShareDialog ref={sheetRef} card={card} actions={actions} onDismiss={dismiss} />

  const later = t('milestoneShare.later')
  const downloadLabel = t('milestoneShare.download')
  const actionProps = canShareFiles
    ? { primaryLabel: t('milestoneShare.share'), onPrimary: handleShare, secondaryLabel: downloadLabel, onSecondary: () => void download(), secondaryBusy: isSharing, tertiaryLabel: later, onTertiary: dismiss }
    : { primaryLabel: downloadLabel, onPrimary: () => void download(), secondaryLabel: later, onSecondary: dismiss }

  return (
    <PromptSheet
      ref={sheetRef}
      orbitState="feliz"
      onAttemptDismiss={dismiss}
      title={t('milestoneShare.title')}
      sentence={t('milestoneShare.body')}
      primaryBusy={isSharing}
      notice={notice}
      {...actionProps}
    >
      {card}
    </PromptSheet>
  )
}
