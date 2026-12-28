'use client'

import { useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useSessionNoticeTarget } from '@/components/ui/session-notice-host'
import { useTranslations } from 'next-intl'
import { useShallow } from 'zustand/react/shallow'
import { getHeldAccountId, useAuthStore } from '@/stores/auth-store'
import { rememberDraftScreenForSignIn } from '@/lib/draft-resume'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'

/**
 * The notice of an ended session. It stays until the person presses Sign in, so the reason is read,
 * and the sign-in opens the same screen again with its draft.
 */
export function ExpiryWarning() {
  const target = useSessionNoticeTarget()
  const { sessionRefreshFailed, logout } = useAuthStore(useShallow((state) => ({ sessionRefreshFailed: state.sessionRefreshFailed, logout: state.logout })))

  const handleSignIn = useCallback(() => {
    void logout({ returnUrl: rememberDraftScreenForSignIn(getHeldAccountId()) })
  }, [logout])

  if (!sessionRefreshFailed) return null
  const notice = <SignedOutNotice onSignIn={handleSignIn} />
  return target ? createPortal(notice, target) : notice
}

function SignedOutNotice({ onSignIn }: Readonly<{ onSignIn: () => void }>) {
  const t = useTranslations()

  return (
    <div
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      className="fixed left-0 right-0 z-toast mx-auto"
      style={{ top: 0, maxWidth: 'var(--app-max-w)' }}
    >
      <div
        className="flex items-center rounded-[var(--r-card)]"
        style={{
          padding: "var(--orbit-space-8) var(--orbit-space-12)",
          marginTop: 'calc(var(--safe-top) + 0.25rem)',
          marginLeft: 'max(var(--orbit-space-12), var(--safe-left))',
          marginRight: 'max(var(--orbit-space-12), var(--safe-right))',
          gap: 12,
          background: 'color-mix(in srgb, var(--status-overdue) 10%, var(--bg))',
          boxShadow:
            'inset 0 0 0 1px color-mix(in srgb, var(--status-overdue) 28%, transparent), var(--shadow-2)',
        }}
      >
        <span aria-hidden="true" className="shrink-0"><OrbitMascot size={48} state="parado" /></span>
        <span
          className="flex-1"
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 14,
            color: 'var(--fg-2)',
          }}
        >
          <span style={{ color: 'var(--status-overdue-text)' }}>
            {t('auth.sessionSignedOut')}
          </span>
        </span>
        <PillButton variant="ghost" size="sm" onClick={onSignIn}>
          {t('auth.signIn')}
        </PillButton>
      </div>
    </div>
  )
}
