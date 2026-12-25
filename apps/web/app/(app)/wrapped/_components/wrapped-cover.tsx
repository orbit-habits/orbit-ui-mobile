'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { RecapSharePeriod } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { PillButton } from '@/components/ui/pill-button'
import { RetryWay } from '@/components/kit/ways'
import { Answers } from '@/components/kit/answers'

const PERIODS = ['week', 'month', 'year'] as const

interface WrappedCoverProps {
  top: ReactNode
  closedMonthLabel?: string
  period: RecapSharePeriod
  onSelectPeriod: (period: RecapSharePeriod) => void
  state: 'loading' | 'failed' | 'empty' | 'ready'
  onStart: () => void
  onRetry: () => void
}

/** The first page of Wrapped: the period as three words, then the way to start. */
export function WrappedCover({ top, closedMonthLabel, period, onSelectPeriod, state, onStart, onRetry }: Readonly<WrappedCoverProps>) {
  const t = useTranslations()
  const views = (
    <Answers oneLine label={t('wrapped.periodGroup')} value={period} onChange={onSelectPeriod} options={PERIODS.map((value) => ({ value, label: t(`wrapped.periods.${value}`) }))} />
  )
  if (state === 'loading') {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col">
        <PageSkeleton shape="sun" label={t('wrapped.loading')} />
        <div className="absolute inset-x-0 top-0 z-6">{top}</div>
      </div>
    )
  }
  if (state === 'failed') {
    return <MomentScreen announce="alert" top={top} title={t('wrapped.failTitle')} line={t('wrapped.error')} scene={{ act: 'tumble', options: { target: 'sky' } }} ways={<RetryWay label={t('wrapped.retry')} onRetry={onRetry} />} />
  }
  if (state === 'empty') {
    return <MomentScreen top={top} title={t('pro.wrapped.none')} line={t('wrapped.empty')} scene={{ act: 'search', options: { target: 'sky' } }}>{views}{closedMonthLabel ? <Caption>{closedMonthLabel}</Caption> : null}</MomentScreen>
  }
  return (
    <MomentScreen paper="moment" top={top} title={splitTitle(t(`wrapped.coverTitles.${period}`).replace(/\.$/, ''))} max={46} line={t('wrapped.coverSubtitle')} scene={{ act: 'system', options: { target: 'sky', size: 1.3 } }}
      ways={<PillButton onClick={onStart}>{t('wrapped.start')}</PillButton>}>
      {views}
      {closedMonthLabel ? <Caption>{closedMonthLabel}</Caption> : null}
    </MomentScreen>
  )
}
