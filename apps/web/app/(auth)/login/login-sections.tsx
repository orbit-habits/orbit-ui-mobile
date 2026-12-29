'use client'

import type { useTranslations } from 'next-intl'
import { suggestEmailDomain } from '@orbit/shared/utils'
import { PillButton } from '@/components/ui/pill-button'

type Translate = ReturnType<typeof useTranslations>

export function LoginOfflineNotice({ t }: Readonly<{ t: Translate }>) {
  return <p role="status" className="k-cap" data-offline-notice>{t('auth.errors.offline')}</p>
}


export function LoginValidationMessage({ message, isOnline }: Readonly<{ message?: string; isOnline: boolean }>) {
  const visibleMessage = isOnline ? message : undefined
  return <p role="status" aria-live="polite" aria-atomic="true"
    className={visibleMessage ? 'k-err whitespace-pre-line' : 'sr-only'}>{visibleMessage}</p>
}

/** A quiet offer of the common domain that the typed one is close to. It never blocks: Continue sends to the typed address. */
export function LoginEmailSuggestion({ email, disabled, onUse, t }: Readonly<{ email: string; disabled: boolean; onUse: (email: string) => void; t: Translate }>) {
  const suggestion = suggestEmailDomain(email)
  return (
    <div role="status" className="empty:hidden">
      {suggestion ? (
        <div data-email-suggestion="" className="flex items-center justify-between gap-3">
          <p className="k-cap min-w-0 break-words">{t('auth.emailSuggestion', { email: suggestion })}</p>
          <PillButton variant="ghost" size="sm" disabled={disabled} onClick={() => onUse(suggestion)}>{t('auth.emailSuggestionUse')}</PillButton>
        </div>
      ) : null}
    </div>
  )
}
