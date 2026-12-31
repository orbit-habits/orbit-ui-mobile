'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { SPACING } from '@orbit/shared/theme'
import { isRecapShareEmpty, type RecapSharePeriod } from '@orbit/shared/utils'
import { useWrapped } from '@/hooks/use-wrapped'
import { useShareCard } from '@/hooks/use-share-card'
import { useReferralInvitation } from '@/hooks/use-referral-invitation'
import { useReferral } from '@/hooks/use-referral'
import { getPublicOrigin } from '@/lib/public-origin'
import type { ShareCardQrHandle } from './share-card-qr'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { RetryWay } from '@/components/kit/ways'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { Share2 } from '@/components/ui/icons'
import { MILESTONE_SHARE_CARD_WIDTH } from '@/components/milestone-share/milestone-share-card'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-card-preview'
import { ShareCard } from './share-card'

const POSTER_ROOM_LOST = 328
const SMALL_WINDOW = 720

function useWindowHeight() {
  const [height, setHeight] = useState(() => (typeof window === 'undefined' ? 800 : window.innerHeight))
  useEffect(() => {
    const measure = () => setHeight(window.innerHeight)
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  return height
}

interface ShareWaysProps {
  canShareFiles: boolean
  disabled: boolean
  isSharing: boolean
  onShare: () => void
  onDownload: () => void
}

function ShareWays({ canShareFiles, disabled, isSharing, onShare, onDownload }: Readonly<ShareWaysProps>) {
  const t = useTranslations()
  return (
    <ActionRow>
      {canShareFiles ? <PillButton disabled={disabled} loading={isSharing} leadingIcon={<Share2 size={20} strokeWidth={1.5} aria-hidden="true" />} onClick={onShare}>{t('shareCard.share')}</PillButton> : null}
      <PillButton variant={canShareFiles ? 'ghost' : 'primary'} disabled={disabled} loading={isSharing && !canShareFiles} onClick={onDownload}>{t('shareCard.download')}</PillButton>
    </ActionRow>
  )
}

function NoCard({ top, failed, onRetry, children }: Readonly<{ top: ReactNode; failed: boolean; onRetry: () => void; children: ReactNode }>) {
  const t = useTranslations()
  if (failed) return <MomentScreen announce="alert" top={top} title={t('shareCard.failTitle')} line={t('shareCard.error')} scene={{ act: 'tumble', options: { target: 'sky' } }} ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />}>{children}</MomentScreen>
  return <MomentScreen top={top} title={t('pro.wrapped.none')} line={t('shareCard.empty')} scene={{ act: 'search', options: { target: 'sky' } }}>{children}</MomentScreen>
}

function ShareFeedback({ hasError, savedFileName }: Readonly<{ hasError: boolean; savedFileName: string | null }>) {
  const t = useTranslations()
  return <>
    <p role="alert" className="k-err">{hasError ? t('shareCard.shareError') : ''}</p>
    <p role="status" className="k-cap">{!hasError && savedFileName ? t('shareCard.saved', { file: savedFileName }) : ''}</p>
  </>
}

interface ShareCardSheetProps {
  opener?: HTMLElement
  onClose: () => void
}

/** The card that a person sends: the period, the poster with their number, and the ways to send it. */
export function ShareCardSheet({ onClose, opener }: Readonly<ShareCardSheetProps>) {
  const t = useTranslations()
  const invitation = useReferralInvitation()
  const [period, setPeriod] = useState<RecapSharePeriod>('week')
  const { recap, isLoading, isError, refetch } = useWrapped(period, { enabled: true })
  const { referralUrl } = useReferral()
  const link = referralUrl || getPublicOrigin()
  const qrRef = useRef<ShareCardQrHandle>(null)
  const { captureRef, isSharing, hasError, savedFileName, canShareFiles, share, download, resetFeedback, reportCaptureError } = useShareCard(qrRef)
  const isEmpty = recap ? isRecapShareEmpty(recap.metrics, 0) : false
  const ready = Boolean(recap && !isLoading && !isError && !isEmpty)
  const disabled = !ready || isSharing
  const question = t('shareCard.periodQuestion')
  const height = useWindowHeight()
  const close = () => { resetFeedback(); onClose() }
  const top = <TopBar onBack={close} backLabel={t('common.close')} />
  const periods = useRef<HTMLDivElement>(null)
  const views = <div ref={periods} data-share-period-question=""><Answers<RecapSharePeriod> oneLine label={question} value={period} options={[{ value: 'week' as const, label: t('shareCard.periods.week') }, { value: 'month' as const, label: t('shareCard.periods.month') }, { value: 'year' as const, label: t('shareCard.periods.year') }].map((option) => ({ ...option, disabled: isSharing }))} onChange={(value) => { if (value === period) return; resetFeedback(); setPeriod(value) }} /></div>
  const noCard = !isLoading && (isError || isEmpty)
  useLayoutEffect(() => {
    if (document.activeElement === document.body) periods.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
  }, [noCard])
  return (
    <MomentOverlay label={question} opener={opener} onClose={close} dataAttributes={{ 'data-share-card-sheet': '' }}>
      <div className="mx-auto flex min-h-0 w-full max-w-[520px] flex-1 flex-col">
      {noCard ? <NoCard top={top} failed={isError} onRetry={() => void refetch()}>{views}</NoCard> : <PageScreen
        top={top}
        scene={{ act: 'perch', options: { target: 'deal', x: 0.74, size: height < SMALL_WINDOW ? 0.8 : 1.2, room: 'sky' } }}
        head={<div className="px-[var(--screen-margin)]">{views}</div>}
        dock={<ShareWays canShareFiles={canShareFiles} disabled={disabled} isSharing={isSharing} onShare={() => { if (recap) void share({ shareTitle: t('shareCard.shareTitle'), shareText: invitation, url: recap.shareDeepLink }) }} onDownload={() => void download()} />}
      >
        {isLoading || (!recap && !isError) ? <div role="progressbar" aria-busy="true" aria-label={t('shareCard.loading')}><Caption>{t('shareCard.loading')}</Caption></div> : null}
        {ready && recap ? <>
          <div data-scene="sky" aria-hidden="true" style={{ height: SPACING.s64 }} /><div data-share-preview="" data-scene="deal" style={{ maxWidth: MILESTONE_SHARE_CARD_WIDTH }}><MilestoneCardPreview start room={Math.max(200, height - POSTER_ROOM_LOST)}><ShareCard recap={recap} variant="progress" link={link} bare /></MilestoneCardPreview></div>
          <div aria-hidden="true" style={{ position: 'absolute', left: '-200vw', top: 0 }}><ShareCard ref={captureRef} qrRef={qrRef} onQrError={reportCaptureError} recap={recap} variant="progress" link={link} /></div>
        </> : null}
        <ShareFeedback hasError={hasError} savedFileName={savedFileName} />
      </PageScreen>}
      </div>
    </MomentOverlay>
  )
}
