import { useCallback, useEffect, useState } from 'react'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { AccessibilityInfo, Platform, Share, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useTranslation } from 'react-i18next'
import { REFERRAL_REWARD_COPY_KEYS, selectReferralReward } from '@orbit/shared/utils'
import { useReferral } from '@/hooks/use-referral'
import { captureError } from '@/lib/sentry'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Fact, Facts } from '@/components/kit/facts'
import { Caption, ErrorText } from '@/components/kit/words'
import { RetryWay } from '@/components/kit/ways'
import { PillButton } from '@/components/ui/pill-button'
import { Share2 } from '@/components/ui/icons'

interface ReferralDrawerProps {
  open: boolean
  onClose: () => void
}

/** Referral details and sharing actions on a full orange moment. The request starts only while it is open. */
export function ReferralDrawer({ open, onClose }: Readonly<ReferralDrawerProps>) {
  return open ? <ReferralDrawerContent onClose={onClose} /> : null
}

function ReferralFacts({ isLoading, isError, stats }: Readonly<Pick<ReturnType<typeof useReferral>, 'isLoading' | 'isError' | 'stats'>>) {
  const { t } = useTranslation()
  if (isLoading) return <View testID="referral-loading" accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')} accessibilityState={{ busy: true }}><Caption>{t('common.loading')}</Caption></View>
  if (isError) return <ErrorText>{t('referral.drawer.loadError')}</ErrorText>
  if (!stats) return null
  return (
    <>
      <Facts>
        <Fact value={`${stats.successfulReferrals} / ${stats.maxReferrals}`} label={t('referral.drawer.completed')} />
        {stats.pendingReferrals > 0 ? <Fact value={String(stats.pendingReferrals)} label={t('referral.drawer.pending')} /> : null}
      </Facts>
      <Caption>{t('referral.reward.eligibility')}</Caption>
    </>
  )
}

function ReferralDrawerContent({ onClose }: Readonly<Pick<ReferralDrawerProps, 'onClose'>>) {
  const { t } = useTranslation()
  const { stats, referralUrl, isLoading, isError, isFetching, refetch } = useReferral()
  const [copied, setCopied] = useState(false)
  const [failedAction, setFailedAction] = useState<'copy' | 'share' | null>(null)
  const isLoaded = !isLoading && !isError
  const reward = selectReferralReward(stats, Platform.OS !== 'ios')

  useEffect(() => {
    if (!copied) return
    const resetTimer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(resetTimer)
  }, [copied])

  const shareLink = useCallback(async () => {
    if (!referralUrl) return
    try {
      const referralMessage = t(REFERRAL_REWARD_COPY_KEYS[reward.kind].shareKey, reward.values)
      await Share.share({ title: t('referral.share.title'), message: `${referralMessage} ${referralUrl}` })
      setFailedAction(null)
    } catch {
      setFailedAction('share')
    }
  }, [referralUrl, reward.kind, reward.values, t])

  const copyLink = useCallback(async () => {
    if (!referralUrl) return
    try {
      await Clipboard.setStringAsync(referralUrl)
      AccessibilityInfo.announceForAccessibility(t('referral.drawer.linkCopied'))
      setFailedAction(null)
      setCopied(true)
    } catch (copyError) {
      captureError(copyError)
      setFailedAction('copy')
    }
  }, [referralUrl, t])

  return (
    <MomentOverlay label={t('pro.invite.title').replace('|', ' ')} onClose={onClose}>
      <MomentScreen
        paper="moment"
        top={<TopBar onBack={onClose} backLabel={t('common.close')} />}
        title={t('pro.invite.title')}
        max={44}
        line={isLoaded && stats ? t(REFERRAL_REWARD_COPY_KEYS[reward.kind].rewardKey, reward.values) : undefined}
        scene={{ act: 'present', options: { target: 'sky' } }}
        ways={isError ? <RetryWay label={t('common.retry')} loading={isFetching} onRetry={() => void refetch()} /> : isLoaded ? <>
          <PillButton leadingIcon={<Share2 size={20} strokeWidth={2} />} onClick={() => void shareLink()}>{t('referral.drawer.share')}</PillButton>
          <PillButton variant="ghost" onClick={() => void copyLink()}>{copied ? t('referral.drawer.linkCopied') : t('referral.drawer.copyLink')}</PillButton>
        </> : undefined}
      >
        <ReferralFacts isLoading={isLoading} isError={isError} stats={stats} />
        {isLoaded ? <Caption>{referralUrl}</Caption> : null}
        {failedAction ? <ErrorText>{t('referral.drawer.actionFailed')}</ErrorText> : null}
      </MomentScreen>
    </MomentOverlay>
  )
}
