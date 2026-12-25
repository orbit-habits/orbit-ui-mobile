import { ListRow } from '@/components/ui/list-row'
import { DeleteAccountModal } from './delete-account-modal'
import { EditNameScreen } from './edit-name-screen'
import { ExportDone } from './export-done'
import { FreshStartModal } from './fresh-start-modal'
import { useDataExport } from './use-data-export'
import { getAnalyticsOptOut, setAnalyticsOptOut } from '@/lib/posthog'

import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { Pencil } from '@/components/ui/icons'
import { SettingsGroup } from '@/components/ui/settings-group'
import type { Profile } from '@orbit/shared/types/profile'
import { useTranslation } from 'react-i18next'
import { usePaperTokens } from '@/components/kit/paper'

interface ProfileContentProps {
  profile: Profile | undefined
  patchProfile: (patch: Partial<Profile>) => void
}

export function ProfileAccountContent({ profile }: Readonly<ProfileContentProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const {
    isExporting,
    exportDone,
    exportError,
    exportData,
    clearExportDone,
  } = useDataExport()
  const [showEditName, setShowEditName] = useState(false)
  const [showFreshStart, setShowFreshStart] = useState(false)
  const [showDeleteAccount, setShowDeleteAccount] = useState(false)
  const [analyticsEnabled, setAnalyticsEnabled] = useState<boolean | null>(null)
  const [analyticsSaveError, setAnalyticsSaveError] = useState(false)
  const analyticsChange = useRef(0)
  useEffect(() => {
    void getAnalyticsOptOut().then((optedOut) => {
      if (analyticsChange.current === 0) setAnalyticsEnabled(!optedOut)
    })
  }, [])
  const onToggleAnalytics = (next: boolean) => {
    const change = ++analyticsChange.current
    setAnalyticsEnabled(next)
    setAnalyticsSaveError(false)
    void setAnalyticsOptOut(!next).catch(() => {
      if (change !== analyticsChange.current) return
      void getAnalyticsOptOut().then((optedOut) => setAnalyticsEnabled(!optedOut))
      setAnalyticsSaveError(true)
      AccessibilityInfo.announceForAccessibility(t('profile.analytics.saveError'))
    })
  }
  return (
    <>
      <SettingsGroup>
        <ListRow key="account" textMode="personal" personalExpanded wrapTitle title={profile?.name ?? t('profile.editName.title')} accessibilityLabel={t('profile.settingsRows.editName', { name: profile?.name ?? t('profile.editName.title'), email: profile?.email ?? '' })} description={profile?.email} trailing={<Pencil size={20} strokeWidth={2} color={tokens.fg3} accessible={false} />} chevron={false} onClick={() => setShowEditName(true)} />
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil exportLabel controls this label under D42. */}
        <ListRow key="export" textMode="label" chevron={false} title={t('profile.settingsRows.export')} value={isExporting ? t('dataExport.preparing') : undefined} description={exportError || undefined} onClick={() => void exportData()} />
        {analyticsEnabled === null ? null : (
          /* eslint-disable-next-line local/max-button-words -- Orbit Perfil draws the analytics switch label. */
          <ListRow textMode="label" title={t('profile.analytics.title')} description={analyticsSaveError ? t('profile.analytics.saveError') : undefined} chevron={false} toggle={{ checked: analyticsEnabled, onChange: onToggleAnalytics }} />
        )}
      </SettingsGroup>
      <View style={{ height: 26 }} />
      <SettingsGroup>
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil fresh controls this label under D42. */}
        <ListRow key="fresh-start" textMode="label" chevron={false} title={t('profile.settingsRows.startOver')} onClick={() => setShowFreshStart(true)} />
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil del controls this label under D42. */}
        <ListRow key="delete" textMode="label" chevron={false} title={t('profile.settingsRows.deleteAccount')} danger onClick={() => setShowDeleteAccount(true)} />
      </SettingsGroup>
      <EditNameScreen open={showEditName} onClose={() => setShowEditName(false)} />
      <FreshStartModal open={showFreshStart} onClose={() => setShowFreshStart(false)} />
      <DeleteAccountModal open={showDeleteAccount} onClose={() => setShowDeleteAccount(false)} profile={profile} />
      {exportDone ? <ExportDone onClose={clearExportDone} /> : null}
    </>
  )
}
