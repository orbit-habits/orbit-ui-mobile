'use client'

import { useTranslations } from 'next-intl'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import type { useSignOut } from '@/hooks/use-sign-out'

/** Asks before a sign-out deletes the checks that are only in this browser (#3160). */
export function SignOutQuestion({ signOut }: Readonly<{ signOut: ReturnType<typeof useSignOut> }>) {
  const t = useTranslations()
  return (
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
  )
}
