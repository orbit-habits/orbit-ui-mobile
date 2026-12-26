import { useState, type ReactNode } from 'react'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { SPACING } from '@orbit/shared/theme'
import { isRecapShareEmpty, type RecapSharePeriod } from '@orbit/shared/utils'
import { useWrapped } from '@/hooks/use-wrapped'
import { useShareCard } from '@/hooks/use-share-card'
import { useReferralInvitation } from '@/hooks/use-referral-invitation'
import { useReferral } from '@/hooks/use-referral'
import { APP_LINK_ORIGIN } from '@/lib/app-link-origin'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { RetryWay } from '@/components/kit/ways'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { ActionRow } from '@/components/ui/action-row'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { Share2 } from '@/components/ui/icons'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-card-preview'
import { ShareCard } from './share-card'

const POSTER_ROOM_LOST = 328

interface ShareWaysProps {
  canShareFiles: boolean
  disabled: boolean
  isSharing: boolean
  onShare: () => void
  onDownload: () => void
}

function ShareWays({ canShareFiles, disabled, isSharing, onShare, onDownload }: Readonly<ShareWaysProps>) {
  const { t } = useTranslation()
  return (
    <ActionRow>
      {canShareFiles ? <PillButton disabled={disabled} loading={isSharing} leadingIcon={<Share2 size={20} strokeWidth={1.5} accessible={false} />} onClick={onShare}>{t('shareCard.share')}</PillButton> : null}
      <PillButton variant={canShareFiles ? 'ghost' : 'primary'} disabled={disabled} loading={isSharing && !canShareFiles} onClick={onDownload}>{t('shareCard.download')}</PillButton>
    </ActionRow>
  )
}

function NoCard({ top, failed, onRetry, children }: Readonly<{ top: ReactNode; failed: boolean; onRetry: () => void; children: ReactNode }>) {
  const { t } = useTranslation()
  if (failed) return <MomentScreen announce="alert" top={top} title={t('shareCard.failTitle')} line={t('shareCard.error')} scene={{ act: 'tumble', options: { target: 'sky' } }} ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />}>{children}</MomentScreen>
  return <MomentScreen top={top} title={t('pro.wrapped.none')} line={t('shareCard.empty')} scene={{ act: 'search', options: { target: 'sky' } }}>{children}</MomentScreen>
}

interface ShareCardSheetProps {
  onClose: () => void
}

const PERIODS = ['week', 'month', 'year'] as const satisfies readonly RecapSharePeriod[]

const SMALL_WINDOW = 720

/** The card that a person sends: the period, the poster with their number, and the ways to send it. */
export function ShareCardSheet({ onClose }: Readonly<ShareCardSheetProps>) {
  const { t } = useTranslation()
  const invitation = useReferralInvitation()
  const [period, setPeriod] = useState<RecapSharePeriod>('week')
  const { recap, isLoading, isError, refetch } = useWrapped(period, { enabled: true })
  const { referralUrl } = useReferral()
  const link = referralUrl || APP_LINK_ORIGIN
  const { shareRef, isSharing, hasError, savedFileName, canShareFiles, share, download, resetFeedback } = useShareCard()
  const isEmpty = recap ? isRecapShareEmpty(recap.metrics, 0) : false
  const ready = Boolean(recap && !isLoading && !isError && !isEmpty)
  const disabled = !ready || isSharing
  const question = t('shareCard.periodQuestion')
  const posterAnchor = useSceneAnchor('deal', 0)
  const skyAnchor = useSceneAnchor('sky')
  const { height } = useWindowDimensions()
  const close = () => { resetFeedback(); onClose() }
  const top = <TopBar onBack={close} backLabel={t('common.close')} />
  const views = <View testID="share-period-question"><Answers<RecapSharePeriod> oneLine label={question} value={period} options={PERIODS.map((value) => ({ value, label: t(`shareCard.periods.${value}`), disabled: isSharing }))} onChange={(value) => { if (value === period) return; resetFeedback(); setPeriod(value) }} /></View>
  if (!isLoading && (isError || isEmpty)) return <MomentOverlay label={question} onClose={close}><NoCard top={top} failed={isError} onRetry={() => void refetch()}>{views}</NoCard></MomentOverlay>
  return (
    <MomentOverlay label={question} onClose={close}>
      <PageScreen
        top={top}
        scene={{ act: 'perch', options: { target: 'deal', x: 0.74, size: height < SMALL_WINDOW ? 0.8 : 1.2, room: 'sky' } }}
        head={views}
        dock={<ShareWays canShareFiles={canShareFiles} disabled={disabled} isSharing={isSharing} onShare={() => { if (recap) void share({ shareTitle: t('shareCard.shareTitle'), shareText: invitation, url: recap.shareDeepLink }) }} onDownload={() => void download()} />}
      >
        {isLoading || (!recap && !isError) ? <View accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLabel={t('shareCard.loading')}><Caption>{t('shareCard.loading')}</Caption></View> : null}
        {ready && recap ? <><View ref={skyAnchor} collapsable={false} pointerEvents="none" style={{ height: SPACING.s64 }} /><View ref={posterAnchor} testID="share-preview"><MilestoneCardPreview room={Math.max(200, height - POSTER_ROOM_LOST)}><ShareCard ref={shareRef} recap={recap} variant="progress" link={link} /></MilestoneCardPreview></View></> : null}
        <View accessibilityRole="alert" accessibilityLiveRegion="polite">{hasError ? <ErrorText>{t('shareCard.shareError')}</ErrorText> : null}</View>
        <View accessibilityLiveRegion="polite">{!hasError && savedFileName ? <Caption>{t('shareCard.saved', { file: savedFileName })}</Caption> : null}</View>
      </PageScreen>
    </MomentOverlay>
  )
}
