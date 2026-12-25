'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { BigTitle } from '@/components/kit/big-title'
import { MomentScreen, PageScreen } from '@/components/kit/screens'
import { Lead } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { useOffline } from '@/hooks/use-offline'

const FAILED_SCENE = { act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } } as const

interface CalendarLoadErrorProps {
  onRetry: () => void
  error?: unknown
  top?: ReactNode
  head?: ReactNode
}

/** The calendar did not open. Orbit holds two loose links, and the retry is the one way on. A read that failed for want of a connection says so. */
export function CalendarLoadError({ onRetry, error, top, head }: Readonly<CalendarLoadErrorProps>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const offline = !isOnline || isNetworkUnavailableError(error)
  const line = t(offline ? 'offline.description' : 'calendar.loadError')
  // eslint-disable-next-line local/no-text-icon-action -- the drawing of the failed calendar has the retry as its one way on
  const retry = <PillButton onClick={onRetry}>{t('calendar.retry')}</PillButton>
  if (head) return (
    <PageScreen name={t('nav.calendar')} top={top} head={head} scene={FAILED_SCENE} fill>
      <div className="flex flex-1 flex-col">
        <div data-scene="sky" className="k-sky k-grow" />
        <div role="alert" className="k-body flex flex-col items-start gap-3 lg:px-0">
          <BigTitle level={2}>{t('calendar.failTitle')}</BigTitle>
          <Lead>{line}</Lead>
          {retry}
        </div>
        <footer className="k-foot k-tabbed" />
      </div>
    </PageScreen>
  )
  return (
    <MomentScreen
      name={t('nav.calendar')}
      top={top}
      title={t('calendar.failTitle')}
      line={line}
      ways={retry}
      scene={FAILED_SCENE}
    />
  )
}
