'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { REFERRAL_REWARD_COPY_KEYS, selectReferralReward } from '@orbit/shared/utils'
import { useReferral } from '@/hooks/use-referral'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Fact, Facts } from '@/components/kit/facts'
import { Caption, ErrorText } from '@/components/kit/words'
import { RetryWay } from '@/components/kit/ways'
import { PillButton } from '@/components/ui/pill-button'
import { Share2 } from '@/components/ui/icons'

interface ReferralDrawerProps {
  open: boolean
  opener?: HTMLElement | null
  onOpenChange: (open: boolean) => void
}

function ReferralFacts({ stats }: Readonly<{ stats: NonNullable<ReturnType<typeof useReferral>['stats']> }>) {
  const t = useTranslations()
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

function useReferralActions(referralUrl: string, reward: ReturnType<typeof selectReferralReward>) {
  const t = useTranslations()
  const [copied, setCopied] = useState(false)
  const [failedAction, setFailedAction] = useState<'copy' | 'share' | null>(null)
  const [canShare] = useState(() => typeof navigator !== 'undefined' && typeof navigator.share === 'function')
  useEffect(() => {
    if (!copied) return
    const resetTimer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(resetTimer)
  }, [copied])
  async function copyLink() {
    if (!referralUrl) return
    try {
      await navigator.clipboard.writeText(referralUrl)
      setFailedAction(null)
      setCopied(true)
    } catch {
      setFailedAction('copy')
    }
  }
  async function shareLink() {
    if (!referralUrl || !canShare) return
    try {
      await navigator.share({ title: t('referral.share.title'), text: t(REFERRAL_REWARD_COPY_KEYS[reward.kind].shareKey, reward.values), url: referralUrl })
      setFailedAction(null)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setFailedAction('share')
    }
  }
  return { copied, failedAction, canShare, copyLink, shareLink }
}

function ReferralWays({ actions }: Readonly<{ actions: ReturnType<typeof useReferralActions> }>) {
  const t = useTranslations()
  const { copied, canShare, copyLink, shareLink } = actions
  return (
    <>
      {canShare ? <PillButton leadingIcon={<Share2 size={20} strokeWidth={2} aria-hidden="true" />} onClick={() => void shareLink()}>{t('referral.drawer.share')}</PillButton> : null}
      <PillButton variant={canShare ? 'ghost' : 'primary'} onClick={() => void copyLink()}>{copied ? t('referral.drawer.linkCopied') : t('referral.drawer.copyLink')}</PillButton>
    </>
  )
}

function ReferralDrawerContent({ onOpenChange, opener }: Readonly<Omit<ReferralDrawerProps, 'open'>>) {
  const t = useTranslations()
  const { stats, referralUrl, isLoading, isError, isFetching, refetch } = useReferral()
  const reward = selectReferralReward(stats)
  const actions = useReferralActions(referralUrl, reward)
  const isLoaded = !isLoading && !isError
  return (
    <OrbitOverlayLayer>
    <MomentOverlay label={t('referral.drawer.title')} paper="moment" opener={opener} onClose={() => onOpenChange(false)} dataAttributes={{ 'data-referral-drawer': '' }}>
      <MomentScreen
        paper="moment"
        top={<TopBar onBack={() => onOpenChange(false)} backLabel={t('common.close')} />}
        title={t('pro.invite.title')}
        max={44}
        line={isLoaded && stats ? t(REFERRAL_REWARD_COPY_KEYS[reward.kind].rewardKey, reward.values) : undefined}
        scene={{ act: 'present', options: { target: 'sky' } }}
        ways={isError ? <RetryWay label={t('common.retry')} loading={isFetching} onRetry={() => void refetch()} /> : isLoaded ? <ReferralWays actions={actions} /> : undefined}
      >
        {isLoading ? <div role="status" aria-label={t('common.loading')} aria-busy="true" data-slot="referral-skeleton"><Caption>{t('common.loading')}</Caption></div> : null}
        {isError ? <ErrorText>{t('referral.drawer.loadError')}</ErrorText> : null}
        {isLoaded && stats ? <ReferralFacts stats={stats} /> : null}
        {isLoaded ? <Caption>{referralUrl}</Caption> : null}
        {actions.failedAction ? <ErrorText>{t('referral.drawer.actionFailed')}</ErrorText> : null}
        <span aria-live="polite" className="sr-only">{actions.copied ? t('referral.drawer.linkCopied') : ''}</span>
      </MomentScreen>
    </MomentOverlay>
    </OrbitOverlayLayer>
  )
}

/** Referral details and sharing actions on a full orange moment. */
export function ReferralDrawer({ open, onOpenChange, opener }: Readonly<ReferralDrawerProps>) {
  return open ? <ReferralDrawerContent onOpenChange={onOpenChange} opener={opener} /> : null
}
