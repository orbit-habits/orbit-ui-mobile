'use client'

import { useEffect, useId, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { gamificationKeys } from '@orbit/shared/query'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import { canPromptEngagement, hasOpenPromptBlockingOverlay, parseMilestoneShareKey } from '@orbit/shared/stores'
import { SETTLE_DELAY_MS } from '@orbit/shared/utils'
import { useUIStore } from '@/stores/ui-store'
import { useEngagementPromptStore } from '@/stores/referral-prompt-store'
import { useFlag } from '@/hooks/use-flag'
import { useAccountScopedState, useResetOnAccountChange } from '@/hooks/use-session-reset'
import { getAccountGeneration } from '@/lib/session-epoch'
import type { MilestoneShareVariant } from '@/components/milestone-share/milestone-share-card'
import type { MilestoneShareActions, MilestoneShareActionState } from '@/components/milestone-share/milestone-share-view'

interface ShownMilestone {
  variant: MilestoneShareVariant
  presentation: typeof import('@/components/milestone-share/milestone-share-view')
}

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
 * Curated milestone share nudge: shows a branded card once no celebration is in flight and the shared re-prompt guard allows it.
 * The view loads only for an armed milestone. The prompt reserves the overlay after the load, so a failed load uses up no milestone.
 */
export function MilestoneSharePrompt() {
  'use no memo' // WHY: React Compiler would cache a query cache read, so it would not see new data. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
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

  const armedKey = armedPrompt?.kind === 'milestone-share' ? armedPrompt.milestoneKey : null

  const [shown, setShown] = useAccountScopedState<ShownMilestone | null>(null)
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

    let cancelled = false
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    const accountGeneration = getAccountGeneration()
    const settled = new Promise<void>((resolve) => { settleTimer = setTimeout(resolve, SETTLE_DELAY_MS) })
    const loading = import('@/components/milestone-share/milestone-share-view')
    void Promise.all([loading, settled]).then(([presentation]) => {
      if (cancelled || getAccountGeneration() !== accountGeneration) return
      if (!useUIStore.getState().tryReservePromptOverlay(promptId)) return
      markEngagementPrompted(armedKey, new Date().toISOString())
      setShown({ variant, presentation })
    }).catch((error: unknown) => {
      window.dispatchEvent(new ErrorEvent('error', { error, message: String(error), cancelable: true }))
    })

    return () => {
      cancelled = true
      clearTimeout(settleTimer)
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

  function renderActions({ canShareFiles, isSharing, hasError, share, download, dismiss }: MilestoneShareActionState): MilestoneShareActions {
    const notice = guided && hasError ? (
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
    const later = t('milestoneShare.later')
    const downloadLabel = t('milestoneShare.download')
    const buttons = canShareFiles
      ? { primaryLabel: t('milestoneShare.share'), onPrimary: share, secondaryLabel: downloadLabel, onSecondary: download, secondaryBusy: isSharing, tertiaryLabel: later, onTertiary: dismiss }
      : { primaryLabel: downloadLabel, onPrimary: download, secondaryLabel: later, onSecondary: dismiss }
    return { ...buttons, primaryBusy: isSharing, notice }
  }

  if (shown === null) return null
  return <shown.presentation.MilestoneShareView variant={shown.variant} guided={guided} celebrationInFlight={celebrationInFlight} renderActions={renderActions} onClosed={() => setShown(null)} />
}
