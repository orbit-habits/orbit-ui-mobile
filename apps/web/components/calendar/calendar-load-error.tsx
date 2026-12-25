'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useOffline } from '@/hooks/use-offline'

interface CalendarLoadErrorProps {
  onRetry: () => void
  error?: unknown
  top?: ReactNode
}

/** The calendar did not open. Orbit holds two loose links, and the retry is the one way on. A read that failed for want of a connection says so. */
export function CalendarLoadError({ onRetry, error, top }: Readonly<CalendarLoadErrorProps>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const offline = !isOnline || isNetworkUnavailableError(error)
  return (
    <MomentScreen
      announce="alert"
      name={t('nav.calendar')}
      top={top}
      title={t('calendar.failTitle')}
      line={t(offline ? 'offline.description' : 'calendar.loadError')}
      // eslint-disable-next-line local/no-text-icon-action -- the drawing of the failed calendar has the retry as its one way on
      ways={<PillButton onClick={onRetry}>{t('calendar.retry')}</PillButton>}
      scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }}
    />
  )
}
