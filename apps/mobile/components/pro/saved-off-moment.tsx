import { useEffect } from 'react'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useFlag } from '@/hooks/use-flag'
import { useOffline } from '@/hooks/use-offline'
import { useSavedOffStore } from '@/stores/saved-off-store'

const SCENE: SceneSpec = { act: 'beside', options: { target: 'sky', name: 'bottle', thing: 1.9, tall: 1.08, size: 1.2 } }

/** The first log saved on the device in a stretch with no connection: Orbit beside the bottle, and the word that the log will sync. */
export function SavedOffMoment() {
  const { t } = useTranslation()
  const guided = useFlag('orbit_guided_flows')
  const { isOnline } = useOffline()
  const visible = useSavedOffStore((state) => state.visible)
  useEffect(() => { if (isOnline) useSavedOffStore.getState().reconnected() }, [isOnline])
  if (!visible) return null
  const close = () => useSavedOffStore.getState().close()
  return (
    <MomentOverlay label={t('pro.saved.title').replace('|', ' ')} onClose={close}>
      <MomentScreen
        title={splitTitle(t('pro.saved.title'))}
        line={t(guided ? 'todayAstra.guided.offlineLog' : 'todayAstra.offlineLog')}
        scene={SCENE}
        ways={<PillButton onClick={close}>{t('result.account.openToday')}</PillButton>}
      />
    </MomentOverlay>
  )
}
