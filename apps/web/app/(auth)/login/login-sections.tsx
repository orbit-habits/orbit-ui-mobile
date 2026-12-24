'use client'

import type { useTranslations } from 'next-intl'

type Translate = ReturnType<typeof useTranslations>

export function LoginOfflineNotice({ t }: Readonly<{ t: Translate }>) {
  return <p role="status" className="k-cap" data-offline-notice>{t('auth.errors.offline')}</p>
}


export function LoginValidationMessage({ message, isOnline }: Readonly<{ message?: string; isOnline: boolean }>) {
  const visibleMessage = isOnline ? message : undefined
  return <p role="status" aria-live="polite" aria-atomic="true"
    className={visibleMessage ? 'k-err whitespace-pre-line' : 'sr-only'}>{visibleMessage}</p>
}
