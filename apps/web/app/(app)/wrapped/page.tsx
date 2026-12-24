'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  formatClosedWrappedMonth,
  parseWrappedRouteSelection,
  type RecapSharePeriod,
  type WrappedRouteSelection,
} from '@orbit/shared/utils'
import { TopBar } from '@/components/kit/top-bar'
import { useBackLabel } from '@/hooks/use-back-label'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useWrapped } from '@/hooks/use-wrapped'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { WrappedCover } from './_components/wrapped-cover'
import { WrappedPlayer } from './_components/wrapped-player'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'

export default function WrappedPage() {
  return (
    <Suspense fallback={<AppToastHost placement="page" />}>
      <WrappedPageRoute />
    </Suspense>
  )
}

function WrappedPageRoute() {
  const searchParams = useSearchParams()
  const initialSelection = parseWrappedRouteSelection(
    searchParams.get('period'),
    searchParams.get('year'),
    searchParams.get('month'),
  )
  const routeKey = initialSelection.closedMonth
    ? `${initialSelection.period}:${initialSelection.closedMonth.year}:${initialSelection.closedMonth.month}`
    : initialSelection.period

  return <WrappedPageContent key={routeKey} initialSelection={initialSelection} />
}

function resolveCoverState({ isLoading, isError, isEmpty, hasRecap }: Readonly<{ isLoading: boolean; isError: boolean; isEmpty: boolean; hasRecap: boolean }>) {
  if (isLoading) return 'loading'
  if (isError) return 'failed'
  if (isEmpty) return 'empty'
  return hasRecap ? 'ready' : 'loading'
}

function WrappedPageContent({ initialSelection }: Readonly<{
  initialSelection: WrappedRouteSelection
}>) {
  const goBackOrFallback = useGoBackOrFallback()
  const backLabel = useBackLabel('/profile')
  const locale = useLocale()
  const [selection, setSelection] = useState(initialSelection)
  const { period, closedMonth } = selection
  const closedMonthLabel = closedMonth && period === 'month' ? formatClosedWrappedMonth(closedMonth, locale) : undefined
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

  const coverState = resolveCoverState({ isLoading: isLoading || isRetrying, isError, isEmpty, hasRecap: Boolean(recap) })
  const playerOpen = isPlaying && recap && !isEmpty
  const wide = useIsWideDesktop()
  const top = <TopBar onBack={() => goBackOrFallback('/profile')} backLabel={backLabel} />
  return (
    <main data-paper={playerOpen ? undefined : coverState === 'ready' ? 'moment' : 'page'} className={`flex ${playerOpen || !wide ? 'h-dvh pt-[var(--safe-top)]' : 'h-full'} w-full flex-col pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]`}>
      {playerOpen ? null : <UpdateAvailableBanner />}
      <div className="flex min-h-0 flex-1 flex-col">
        {playerOpen ? null : <WrappedCover top={top} closedMonthLabel={closedMonthLabel} period={period} onSelectPeriod={selectPeriod} state={coverState} onStart={startPlayer} onRetry={() => void retryCover()} />}
      </div>
      {playerOpen && (
        <WrappedPlayer
          slides={slides}
          recap={recap}
          period={period}
          closedMonth={closedMonth}
          onClose={() => setIsPlaying(false)}
          notice={(
            <>
              <UpdateAvailableBanner inset="inline" />
              <div className="px-4 pt-2 empty:hidden"><AppToastHost /></div>
            </>
          )}
        />
      )}
    </main>
  )
}
