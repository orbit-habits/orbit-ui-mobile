import { useTranslation } from 'react-i18next'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { ListRow } from '@/components/ui/list-row'
import { useSignOut } from '@/hooks/use-sign-out'

/** The Sign out row of the profile. It asks before a sign-out deletes changes that are only on this device (#3164). */
export function SignOutRow({ onTitleWraps }: Readonly<{ onTitleWraps?: (wrapped: boolean) => void }>) {
  const { t } = useTranslation()
  const signOut = useSignOut()
  return <>
    {/* eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil signOut controls this label under D42. */}
    <ListRow textMode="label" compact chevron={false} onTitleWraps={onTitleWraps} busy={signOut.busy} title={t('profile.settingsRows.signOut')} onClick={() => void signOut.request()} />
    <ConfirmSheet
      open={signOut.unsent > 0}
      destructive
      title={t('profile.signOutUnsent.title')}
      message={t('profile.signOutUnsent.message', { count: signOut.unsent })}
      cancelLabel={t('profile.signOutUnsent.stay')}
      confirmLabel={t('profile.signOutUnsent.confirm')}
      onCancel={signOut.stay}
      onConfirm={signOut.confirm}
    />
  </>
}
