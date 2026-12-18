'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import type { PromptSheetProps } from '@orbit/shared/contracts/overlay'
import { referralKeys } from '@orbit/shared/query'
import type { ReferralDashboard } from '@orbit/shared/types/referral'
import { buildReferralUrl } from '@orbit/shared/utils'
import { MilestoneShareCard, type MilestoneShareVariant } from '@/components/milestone-share/milestone-share-card'
import { MilestoneCardPreview, MilestoneShareDialog } from '@/components/milestone-share/milestone-share-dialog'
import type { ShareCardQrHandle } from '@/components/share/share-card-qr'
import { PromptActions, PromptSheet } from '@/components/ui/prompt-sheet'
import { useSheetHost } from '@/components/ui/sheet'
import { useShareCard } from '@/hooks/use-share-card'
import { getPublicOrigin } from '@/lib/public-origin'

export interface MilestoneShareActionState {
  canShareFiles: boolean
  isSharing: boolean
  hasError: boolean
  share: () => void
  download: () => void
  dismiss: () => void
}

export type MilestoneShareActions = Pick<PromptSheetProps, 'primaryLabel' | 'onPrimary' | 'primaryBusy' | 'secondaryLabel' | 'onSecondary' | 'secondaryBusy' | 'tertiaryLabel' | 'onTertiary' | 'notice'>

interface MilestoneShareViewProps {
  variant: MilestoneShareVariant
  guided: boolean
  celebrationInFlight: boolean
  renderActions: (state: MilestoneShareActionState) => MilestoneShareActions
  onClosed: () => void
}

/**
 * The card of an earned milestone, which hands off to native share or download.
 * Under `orbit_guided_flows` it is a centred dialog. That dialog leaves the screen while a celebration shows and returns after it, so a view holds one live Orbit.
 */
export function MilestoneShareView({ variant, guided, celebrationInFlight, renderActions, onClosed }: Readonly<MilestoneShareViewProps>) {
  const t = useTranslations()
  const { sheetRef, closeSheet } = useSheetHost()
  const queryClient = useQueryClient()
  const cachedReferral = queryClient.getQueryData<ReferralDashboard>(referralKeys.all)
  const referralUrl = buildReferralUrl(cachedReferral?.code, getPublicOrigin())
  const qrRef = useRef<ShareCardQrHandle>(null)
  const { captureRef, isSharing, hasError, canShareFiles, share, download, resetFeedback, reportCaptureError } = useShareCard(referralUrl ? qrRef : undefined)

  function dismiss() {
    resetFeedback()
    closeSheet(onClosed)
  }

  function handleShare() {
    void share({
      shareTitle: t('milestoneShare.shareTitle'),
      shareText: t('milestoneShare.shareText'),
      url: referralUrl,
    })
  }

  const card = <MilestoneShareCard key={referralUrl ? 'referral' : 'plain'} ref={captureRef} qrRef={referralUrl ? qrRef : undefined} onQrError={reportCaptureError} variant={variant} referralUrl={referralUrl} />
  const actions = renderActions({ canShareFiles, isSharing, hasError, share: handleShare, download: () => void download(), dismiss })

  if (guided) return celebrationInFlight ? null : <MilestoneShareDialog ref={sheetRef} card={card} actions={<PromptActions {...actions} />} onDismiss={dismiss} />

  const { notice: _notice, ...sheetActions } = actions
  return (
    <PromptSheet
      ref={sheetRef}
      orbitState="feliz"
      onAttemptDismiss={dismiss}
      title={t('milestoneShare.title')}
      sentence={t('milestoneShare.body')}
      sentenceError={hasError ? t('milestoneShare.shareError') : undefined}
      {...sheetActions}
    >
      <MilestoneCardPreview>{card}</MilestoneCardPreview>
    </PromptSheet>
  )
}
