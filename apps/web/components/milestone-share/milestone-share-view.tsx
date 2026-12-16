'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryClient } from '@tanstack/react-query'
import { referralKeys } from '@orbit/shared/query'
import type { ReferralDashboard } from '@orbit/shared/types/referral'
import { buildReferralUrl } from '@orbit/shared/utils'
import { MilestoneShareCard, type MilestoneShareVariant } from '@/components/milestone-share/milestone-share-card'
import { MilestoneShareDialog } from '@/components/milestone-share/milestone-share-dialog'
import type { ShareCardQrHandle } from '@/components/share/share-card-qr'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { PromptQuietAction } from '@/components/ui/prompt-quiet-action'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useFlag } from '@/hooks/use-flag'
import { useShareCard } from '@/hooks/use-share-card'
import { getPublicOrigin } from '@/lib/public-origin'

interface MilestoneShareViewProps {
  variant: MilestoneShareVariant
  celebrationInFlight: boolean
  onClosed: () => void
}

/**
 * The card of an earned milestone with its actions, which hand off to native share or download.
 * Under `orbit_guided_flows` it is a centred dialog. That dialog leaves the screen while a celebration shows and returns after it, so a view holds one live Orbit.
 */
export function MilestoneShareView({ variant, celebrationInFlight, onClosed }: Readonly<MilestoneShareViewProps>) {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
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
    void share({ shareTitle: t('milestoneShare.shareTitle'), shareText: t('milestoneShare.shareText'), url: referralUrl })
  }

  const card = <MilestoneShareCard key={referralUrl ? 'referral' : 'plain'} ref={captureRef} qrRef={referralUrl ? qrRef : undefined} onQrError={reportCaptureError} variant={variant} referralUrl={referralUrl} />
  const actions = (
    <>
      {hasError && (
        <p role="alert" className="m-0 w-full text-center text-[var(--status-bad-text)]" style={{ fontSize: 14 }}>{t('milestoneShare.shareError')}</p>
      )}
      <ActionRow>
        <PromptQuietAction onClick={dismiss}>{t('milestoneShare.later')}</PromptQuietAction>
        <PillButton size="sm" variant={canShareFiles ? 'ghost' : 'primary'} loading={isSharing} disabled={isSharing} onClick={() => void download()}>{t('milestoneShare.download')}</PillButton>
        {canShareFiles && (
          <PillButton size="sm" loading={isSharing} disabled={isSharing} onClick={handleShare}>{t('milestoneShare.share')}</PillButton>
        )}
      </ActionRow>
    </>
  )

  if (guided) return celebrationInFlight ? null : <MilestoneShareDialog ref={sheetRef} card={card} actions={actions} onDismiss={dismiss} />

  return (
    <Sheet ref={sheetRef} open onAttemptDismiss={dismiss} title={t('milestoneShare.title')} actions={actions}>
      <div className="flex flex-col items-center gap-4">
        {card}
        <p className="m-0 text-center font-sans text-base leading-[1.5] text-[var(--fg-2)]">{t('milestoneShare.body')}</p>
      </div>
    </Sheet>
  )
}
