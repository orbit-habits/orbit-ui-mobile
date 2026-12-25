import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Caption } from '@/components/kit/words'
import { useTranslation } from 'react-i18next'
import type { RecapSharePeriod } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen } from '@/components/kit/screens'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { PillButton } from '@/components/ui/pill-button'
import { RetryWay } from '@/components/kit/ways'
import { useScreen } from '@/components/kit/use-screen'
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

function Views({ period, onSelectPeriod }: Readonly<Pick<WrappedCoverProps, 'period' | 'onSelectPeriod'>>) {
  const { t } = useTranslation()
  return <Answers oneLine label={t('wrapped.periodGroup')} value={period} onChange={onSelectPeriod} options={PERIODS.map((value) => ({ value, label: t(`wrapped.periods.${value}`) }))} />
}

/** The first page of Wrapped: the period as three words, then the way to start. */
export function WrappedCover({ top, closedMonthLabel, period, onSelectPeriod, state, onStart, onRetry }: Readonly<WrappedCoverProps>) {
  const { t } = useTranslation()
  const { left, right } = useScreen()
  if (state === 'loading') {
    return (
      <View style={{ flex: 1 }}>
        {top}
        <View style={{ paddingLeft: left, paddingRight: right }}><Views period={period} onSelectPeriod={onSelectPeriod} /></View>
        <PageSkeleton shape="sun" label={t('wrapped.loading')} top={null} />
      </View>
    )
  }
  if (state === 'failed') {
    return <MomentScreen announce="alert" top={top} title={t('wrapped.failTitle')} line={t('wrapped.error')} scene={{ act: 'tumble', options: { target: 'sky' } }} ways={<RetryWay label={t('wrapped.retry')} onRetry={onRetry} />}><Views period={period} onSelectPeriod={onSelectPeriod} /></MomentScreen>
  }
  if (state === 'empty') {
    return <MomentScreen top={top} title={t('pro.wrapped.none')} line={t('wrapped.empty')} scene={{ act: 'search', options: { target: 'sky' } }}><Views period={period} onSelectPeriod={onSelectPeriod} />{closedMonthLabel ? <Caption>{closedMonthLabel}</Caption> : null}</MomentScreen>
  }
  return (
    <MomentScreen paper="moment" top={top} title={splitTitle(t(`wrapped.coverTitles.${period}`).replace(/\.$/, ''))} max={46} line={t('wrapped.coverSubtitle')} scene={{ act: 'system', options: { target: 'sky', size: 1.3 } }}
      ways={<PillButton onClick={onStart}>{t('wrapped.start')}</PillButton>}>
      <Views period={period} onSelectPeriod={onSelectPeriod} />
      {closedMonthLabel ? <Caption>{closedMonthLabel}</Caption> : null}
    </MomentScreen>
  )
}
