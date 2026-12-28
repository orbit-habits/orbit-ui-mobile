'use client'

import { ListRow } from '@/components/ui/list-row'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { getAnalyticsOptOut, setAnalyticsOptOut, subscribeAnalyticsOptOut } from '@/lib/posthog'
import { DeleteAccountModal } from './delete-account-modal'
import { EditNameScreen } from './edit-name-screen'
import { FreshStartModal } from './fresh-start-modal'
import { ExportDone } from './export-done'
import { useDataExport } from './use-data-export'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { takeDraftResume } from '@/lib/draft-resume'
import { useHeldAccountId } from '@/stores/auth-store'
import { Pencil } from '@/components/ui/icons'
import { SettingsGroup } from '@/components/ui/settings-group'
import type { Profile } from '@orbit/shared/types/profile'
import { useTranslations } from 'next-intl'

interface ProfileContentProps {
  profile: Profile | undefined
}

const getServerAnalyticsOptOut = () => null

export function ProfileAccountContent({ profile }: Readonly<ProfileContentProps>) {
  const t = useTranslations()
  const {
    isExporting,
    exportDone,
    exportError,
    exportData,
    clearExportDone,
  } = useDataExport()
  const [showEditName, setShowEditName] = useAccountScopedState(false)
  const heldAccountId = useHeldAccountId()
  useEffect(() => {
    if (takeDraftResume('profile-name', heldAccountId, heldAccountId)) setShowEditName(true)
  }, [heldAccountId, setShowEditName])
  const [showFreshStart, setShowFreshStart] = useAccountScopedState(false)
  const [showDeleteAccount, setShowDeleteAccount] = useAccountScopedState(false)
  const optedOut = useSyncExternalStore(subscribeAnalyticsOptOut, getAnalyticsOptOut, getServerAnalyticsOptOut)
  const analyticsEnabled = optedOut === null ? null : !optedOut
  const [analyticsSaveError, setAnalyticsSaveError] = useState(false)
  const analyticsChange = useRef(0)
  const onToggleAnalytics = (next: boolean) => {
    const change = ++analyticsChange.current
    setAnalyticsSaveError(false)
    void setAnalyticsOptOut(!next).catch(() => {
      if (change !== analyticsChange.current) return
      setAnalyticsSaveError(true)
    })
  }
  return (
    <>
      <SettingsGroup>
        <ListRow key="account" textMode="personal" personalExpanded personalTextInsetStart={false} wrapTitle title={profile?.name ?? t('profile.editName.title')} accessibilityLabel={t('profile.settingsRows.editName', { name: profile?.name ?? t('profile.editName.title'), email: profile?.email ?? '' })} description={profile?.email} trailing={<Pencil size={20} strokeWidth={2} aria-hidden="true" />} chevron={false} onClick={() => setShowEditName(true)} />
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil exportLabel controls this label under D42. */}
        <ListRow key="export" textMode="label" chevron={false} title={t('profile.settingsRows.export')} value={isExporting ? t('dataExport.preparing') : undefined} description={exportError ?? undefined} onClick={() => void exportData()} />
        {analyticsEnabled === null ? null : (
          // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil analytics row controls this label under D42.
          <div><ListRow textMode="label" title={t('profile.analytics.title')} description={analyticsSaveError ? t('profile.analytics.saveError') : undefined} chevron={false} toggle={{ checked: analyticsEnabled, onChange: onToggleAnalytics }} /><span role="status" aria-live="polite" className="sr-only">{analyticsSaveError ? t('profile.analytics.saveError') : null}</span></div>
        )}
      </SettingsGroup>
      <SettingsGroup>
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil fresh controls this label under D42. */}
        <ListRow key="fresh-start" textMode="label" chevron={false} title={t('profile.settingsRows.startOver')} onClick={() => setShowFreshStart(true)} />
        {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil del controls this label under D42. */}
        <ListRow key="delete" textMode="label" chevron={false} title={t('profile.settingsRows.deleteAccount')} danger onClick={() => setShowDeleteAccount(true)} />
      </SettingsGroup>
      <EditNameScreen open={showEditName} onOpenChange={setShowEditName} />
      <FreshStartModal open={showFreshStart} onOpenChange={setShowFreshStart} />
      <DeleteAccountModal open={showDeleteAccount} onOpenChange={setShowDeleteAccount} profile={profile} />
      {exportDone ? <ExportDone onClose={clearExportDone} /> : null}
    </>
  )
}
