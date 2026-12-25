import { useTranslation } from 'react-i18next'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen } from '@/components/kit/screens'
import { FlowScreen } from '@/components/ui/flow-screen'
import { PillButton } from '@/components/ui/pill-button'

/** The data file is saved: Orbit says so on a page of its own. */
export function ExportDone({ onClose }: Readonly<{ onClose: () => void }>) {
  const { t } = useTranslation()
  return (
    <FlowScreen label={t('profile.settingsRows.export')} onDismiss={onClose}>
      <MomentScreen scene={PROFILE_SCENES.exported} title={t('profile.export.title')} line={t('dataExport.ready')} ways={<PillButton onPress={onClose}>{t('common.done')}</PillButton>} />
    </FlowScreen>
  )
}
