import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useOffline } from '@/hooks/use-offline'

/** The calendar did not open. Orbit holds two loose links, and the retry is the one way on. A read that failed for want of a connection says so. */
export function CalendarLoadError({ onRetry, error, top }: Readonly<{ onRetry: () => void; error?: unknown; top?: ReactNode }>) {
  const { t } = useTranslation()
  const { isOnline } = useOffline()
  const offline = !isOnline || isNetworkUnavailableError(error)
  return (
    <MomentScreen
      announce="alert"
      top={top}
      title={t('calendar.failTitle')}
      line={t(offline ? 'offline.description' : 'calendar.loadError')}
      // eslint-disable-next-line local/no-text-icon-action -- the retry is the one way on of a failed screen
      ways={<PillButton onClick={onRetry}>{t('calendar.retry')}</PillButton>}
      scene={{ act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } }}
    />
  )
}
