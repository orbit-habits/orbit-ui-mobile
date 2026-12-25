import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { RetryWay } from '@/components/kit/ways'
import { isMissingResourceError, isNetworkUnavailableError } from '@orbit/shared/utils'

const GONE_SCENE = { act: 'search', options: { target: 'sky', size: 1.4 } } as const
const CUT_SCENE = { act: 'chain', options: { target: 'sky', state: 'cut', size: 0.95 } } as const

/** The page of a habit that did not open. A habit that the API does not know any more says so, with one way to Today. Any other failure shows the cut chain, its words (the connection words when the read had no network) and a retry. */
export function HabitDetailLoadError({ top, error: failure, retryLabel, onRetry }: Readonly<{ top: React.ReactNode; error?: unknown; retryLabel: string; onRetry: () => void }>) {
  const { t } = useTranslation()
  const router = useRouter()
  if (isMissingResourceError(failure)) {
    return <MomentScreen announce="alert" top={top} scene={GONE_SCENE} title={t('habits.detail.goneTitle')} line={t('habits.detail.goneLine')} ways={<PillButton onClick={() => router.replace('/(tabs)')}>{t('habits.detail.goneAction')}</PillButton>} />
  }
  return <MomentScreen announce="alert" top={top} scene={CUT_SCENE} title={t('habits.detail.errorTitle')} line={t(isNetworkUnavailableError(failure) ? 'offline.description' : 'habits.detail.loadError')}
    ways={<RetryWay label={retryLabel} onRetry={onRetry} />} />
}
