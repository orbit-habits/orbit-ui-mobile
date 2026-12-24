'use client'

import { useTranslations } from 'next-intl'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { FlowScreen } from '@/components/ui/flow-screen'

/** The data file is saved: Orbit says so on a page of its own. */
export function ExportDone({ onClose }: Readonly<{ onClose: () => void }>) {
  const t = useTranslations()
  return (
    <FlowScreen label={t('profile.settingsRows.export')} onDismiss={onClose}>
      <MomentScreen scene={PROFILE_SCENES.exported} title={t('profile.export.title')} line={t('dataExport.done')} ways={<PillButton onClick={onClose}>{t('common.done')}</PillButton>} />
    </FlowScreen>
  )
}
