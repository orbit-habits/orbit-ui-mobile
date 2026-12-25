import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { BigTitle } from '@/components/kit/big-title'
import { MomentScreen, PageScreen, Sky } from '@/components/kit/screens'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { Lead } from '@/components/kit/words'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { PillButton } from '@/components/ui/pill-button'
import { useOffline } from '@/hooks/use-offline'

const FAILED_SCENE = { act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } } as const

/** The calendar did not open. Orbit holds two loose links, and the retry is the one way on. A read that failed for want of a connection says so. */
export function CalendarLoadError({ onRetry, error, top, head }: Readonly<{ onRetry: () => void; error?: unknown; top?: ReactNode; head?: ReactNode }>) {
  const { t } = useTranslation()
  const { isOnline } = useOffline()
  const offline = !isOnline || isNetworkUnavailableError(error)
  const { margin } = useScreen()
  const clearance = useShellScrollerClearance()
  const line = t(offline ? 'offline.description' : 'calendar.loadError')
  // eslint-disable-next-line local/no-text-icon-action -- the retry is the one way on of a failed screen
  const retry = <PillButton onClick={onRetry}>{t('calendar.retry')}</PillButton>
  if (head) return (
    <PageScreen top={top} head={head} scene={FAILED_SCENE} fill>
      <View style={{ flex: 1, alignItems: 'flex-start', gap: 12, paddingHorizontal: margin, paddingBottom: clearance === 0 ? SIZES.scroll.bottom : clearance }}>
        <View style={{ flex: 1, alignSelf: 'stretch' }}><Sky /></View>
        <BigTitle>{t('calendar.failTitle')}</BigTitle>
        <Lead>{line}</Lead>
        {retry}
      </View>
    </PageScreen>
  )
  return (
    <MomentScreen
      top={top}
      title={t('calendar.failTitle')}
      line={line}
      ways={retry}
      scene={FAILED_SCENE}
    />
  )
}
