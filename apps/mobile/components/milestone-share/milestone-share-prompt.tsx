import { PillButton } from '@/components/ui/pill-button'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { gamificationKeys, referralKeys } from '@orbit/shared/query'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import type { ReferralDashboard } from '@orbit/shared/types/referral'
import { canPromptEngagement, hasOpenPromptBlockingOverlay, parseMilestoneShareKey } from '@orbit/shared/stores'
import { buildReferralUrl , SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { useSheetHost } from '@/components/ui/sheet'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { ActionRow } from '@/components/ui/action-row'

import { PromptQuietAction } from '@/components/ui/prompt-quiet-action'
import { useShareCard } from '@/hooks/use-share-card'
import { createTokensV2 } from '@/lib/theme'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'
import { useAppTheme } from '@/lib/use-app-theme'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useFlag } from '@/hooks/use-flag'
import {
  MilestoneShareCard,
  type MilestoneShareVariant,
} from '@/components/milestone-share/milestone-share-card'
import { MilestoneShareDialog } from '@/components/milestone-share/milestone-share-dialog'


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
 * Under `orbit_guided_flows` it is a centred dialog. That dialog leaves the screen while a celebration shows and returns after it, so a view holds one live Orbit.
 */
export function MilestoneSharePrompt({ suppressed }: Readonly<{ suppressed: boolean }>) {
  const { t } = useTranslation()
  const guided = useFlag('orbit_guided_flows')
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )
  const styles = useMemo(() => createStyles(tokens), [tokens])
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
  const notice = hasError ? (
    <Text
      accessibilityRole="alert"
      style={[styles.errorText, { width: '100%' }]}
    >
      {t('milestoneShare.shareError')}
    </Text>
  ) : null
  const actions = (
    <>
      {notice}
      <ActionRow>
        <PromptQuietAction
          accessibleName={t('milestoneShare.later')}
          onClick={dismiss}
        >
          {t('milestoneShare.later')}
        </PromptQuietAction>
        <PillButton size="sm" loading={isSharing} disabled={isSharing} onClick={shareMilestone}>{t('milestoneShare.share')}</PillButton>
      </ActionRow>
    </>
  )

  if (guided) return celebrationInFlight ? null : <MilestoneShareDialog card={card} actions={actions} onDismiss={dismiss} />

  return (
    <PromptSheet
      ref={sheetRef}
      orbitState="feliz"
      onClose={() => setShown(null)}
      title={t('milestoneShare.title')}
      sentence={t('milestoneShare.body')}
      primaryLabel={t('milestoneShare.share')}
      onPrimary={shareMilestone}
      primaryBusy={isSharing}
      secondaryLabel={t('milestoneShare.later')}
      onSecondary={dismiss}
      notice={notice}
    >
      <View style={styles.cardWrap}>
        {card}
      </View>
    </PromptSheet>
  )
}

function createStyles(tokens: ReturnType<typeof createTokensV2>) {
  return StyleSheet.create({
    cardWrap: {
      alignItems: 'center',
    },
    errorText: {
      textAlign: 'center',
      fontFamily: 'Geist_400Regular',
      fontSize: 14,
      color: tokens.statusBadText,
    },
  })
}
