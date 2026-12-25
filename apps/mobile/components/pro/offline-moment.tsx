import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { ReactNode } from 'react'
import { MomentScreen } from '@/components/kit/screens'
import { RetryWay } from '@/components/kit/ways'

const SCENE: SceneSpec = { act: 'chain', options: { target: 'sky', state: 'cut' } }

/** A page with nothing to show and no connection: Orbit with the cut chain, one sentence and the way to try again. A page with saved data keeps showing it. */
export function OfflineMoment({ onRetry, action }: Readonly<{ onRetry?: () => void; action?: ReactNode }>) {
  const { t } = useTranslation()
  return (
    <View style={{ flex: 1 }} testID="offline-moment">
      <MomentScreen
        announce="alert"
        title={t('offline.title')}
        line={t('todayAstra.offline')}
        scene={SCENE}
        ways={action ?? <RetryWay label={t('common.retry')} onRetry={() => onRetry?.()} />}
      />
    </View>
  )
}
