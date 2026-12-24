import { useState } from 'react'
import { View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useTranslation } from 'react-i18next'
import {
  formatClosedWrappedMonth,
  parseWrappedRouteSelection,
  type RecapSharePeriod,
  type WrappedRouteSelection,
} from '@orbit/shared/utils'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useWrapped } from '@/hooks/use-wrapped'
import { TopBar } from '@/components/kit/top-bar'
import { WrappedCover } from '@/components/wrapped/wrapped-cover'
import { WrappedPlayer } from '@/components/wrapped/wrapped-player'

export default function WrappedScreen() {
  const routeParams = useLocalSearchParams<{
    period?: string | string[]
    year?: string | string[]
    month?: string | string[]
  }>()
  const initialSelection = parseWrappedRouteSelection(
    routeParams.period,
    routeParams.year,
    routeParams.month,
  )
  const routeKey = initialSelection.closedMonth
    ? `${initialSelection.period}:${initialSelection.closedMonth.year}:${initialSelection.closedMonth.month}`
    : initialSelection.period

  return <WrappedScreenContent key={routeKey} initialSelection={initialSelection} />
}

function WrappedScreenContent({ initialSelection }: Readonly<{
  initialSelection: WrappedRouteSelection
}>) {
  const goBackOrFallback = useGoBackOrFallback()
  const backLabel = useBackLabel('/profile')
  const { i18n } = useTranslation()
  const [selection, setSelection] = useState(initialSelection)
  const { period, closedMonth } = selection
  const closedMonthLabel = closedMonth && period === 'month' ? formatClosedWrappedMonth(closedMonth, i18n.language) : undefined
  const [isPlaying, setIsPlaying] = useState(false)
  const [isRetrying, setIsRetrying] = useState(false)
  const { recap, slides, isEmpty, isLoading, isError, refetch } = useWrapped(period, {
    active: isPlaying,
    closedMonth,
  })

  function selectPeriod(next: RecapSharePeriod) {
    setSelection({ period: next })
    setIsPlaying(false)
  }

  function startPlayer() {
    if (!recap || isEmpty) return
    setIsPlaying(true)
  }

  async function retryCover() {
    setIsRetrying(true)
    try {
      await refetch()
    } finally {
      setIsRetrying(false)
    }
  }

  const coverState = isLoading || isRetrying
    ? 'loading'
    : isError
      ? 'failed'
      : isEmpty
        ? 'empty'
        : recap
          ? 'ready'
          : 'loading'

  if (isPlaying && recap && !isEmpty) {
    return (
      <View style={{ flex: 1 }}>
        <WrappedPlayer slides={slides} recap={recap} period={period} closedMonth={closedMonth} onClose={() => setIsPlaying(false)} />
      </View>
    )
  }
  return (
    <View style={{ flex: 1 }}>
      <WrappedCover
        top={<TopBar onBack={() => goBackOrFallback('/profile')} backLabel={backLabel} />}
        closedMonthLabel={closedMonthLabel}
        period={period}
        onSelectPeriod={selectPeriod}
        state={coverState}
        onStart={startPlayer}
        onRetry={() => void retryCover()}
      />
    </View>
  )
}
