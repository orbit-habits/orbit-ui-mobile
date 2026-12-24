'use client'

import type { ReactNode } from 'react'
import type { useTranslations } from 'next-intl'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { MomentScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { HasList } from './has-list'
import { formatBillingDate } from './styles'

/** What a person sees when Pro ended: the plain facts, what pauses, and the way to subscribe again or to stay free. */
export function SubscriptionNotice({ top, status, locale, onResubscribe, onStayFree, t }: Readonly<{
  top: ReactNode
  status: SubscriptionStatus | null
  locale: string
  onResubscribe?: () => void
  onStayFree: () => void
  t: ReturnType<typeof useTranslations>
}>) {
  if (!status || status.hasProAccess || (!status.lapseReason && !status.subscriptionEndedAtUtc)) return null
  const endedAt = status.subscriptionEndedAtUtc ? formatBillingDate(status.subscriptionEndedAtUtc, locale) : null
  const paymentFailed = status.lapseReason === 'payment_failed'
  const lost = [t('upgrade.billing.lapsed.lostMessages', { limit: status.aiMessagesLimit }), t('upgrade.billing.lapsed.lostCalendar'), t('upgrade.billing.lapsed.lostRetrospective')]
  return (
    <MomentScreen
      top={top}
      title={t('upgrade.billing.lapsed.title').replace(/^(\S+ \S+) /, '$1|')}
      line={t('upgrade.billing.lapsed.body')}
      scene={{ act: 'nap', options: { target: 'sky', size: 1.5 } }}
      ways={<>
        {onResubscribe ? <PillButton onClick={onResubscribe}>{t('upgrade.billing.lapsed.action')}</PillButton> : null}
        <PillButton variant="ghost" onClick={onStayFree}>{t('trial.expired.continueFree')}</PillButton>
      </>}
    >
      {endedAt ? <Caption>{t(paymentFailed ? 'upgrade.billing.lapsed.payment_failed' : 'upgrade.billing.lapsed.ended', { date: endedAt })}</Caption> : null}
      {paymentFailed && !endedAt ? <Caption>{t('upgrade.billing.paymentIssue.title')}</Caption> : null}
      {paymentFailed ? <Caption>{t('upgrade.billing.lapsed.paymentFix')}</Caption> : null}
      <div className="k-s16" />
      <HasList off label={t('upgrade.included')} items={lost} />
    </MomentScreen>
  )
}
