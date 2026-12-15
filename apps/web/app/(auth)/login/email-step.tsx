import { SIGN_IN_BUTTON_HEIGHT } from '@orbit/shared/theme'
import { AppleSignInLogo } from '@/components/auth/apple-sign-in-logo'
import { GoogleMark } from '@/components/auth/google-mark'
import Link from 'next/link'
import type { ReactNode } from 'react'
import type { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { KeyboardRevealGroup } from '@/components/ui/keyboard-reveal-group'
import { deriveLoginEmailErrors } from '@orbit/shared/utils'
import { LoginOfflineNotice } from './login-sections'

interface EmailStepProps {
  email: string
  emailFocusRequest: number
  onEmailChange: (email: string) => void
  isSubmitting: boolean
  isGoogleLoading: boolean
  isAppleLoading?: boolean
  isOnline: boolean
  canSubmitTurnstile: boolean
  turnstileWidget: ReactNode
  fieldError?: string
  errorKey: string | null
  errorMessage: string | null
  onSendCode: () => void
  onSignInWithGoogle: () => void
  onSignInWithApple?: () => void
  t: ReturnType<typeof useTranslations>
  sendCodeLabel?: string
}

/** The two provider ways in, with the offline reason and the provider failure under them. */
export function LoginProviderActions({ disabled, isGoogleLoading, isAppleLoading, isOnline, error, onSignInWithGoogle, onSignInWithApple, t }: Readonly<{
  disabled: boolean; isGoogleLoading: boolean; isAppleLoading: boolean; isOnline: boolean; error: string | null
  onSignInWithGoogle: () => void; onSignInWithApple: (() => void) | undefined; t: ReturnType<typeof useTranslations>
}>) {
  return <>
    <div className="flex flex-col">
      {/* eslint-disable-next-line local/max-button-words -- Google's approved sign-in wording is required. */}
      <PillButton brand="google" leadingIcon={<GoogleMark />} variant="ghost" disabled={disabled}
        loading={isGoogleLoading} onClick={onSignInWithGoogle}>{t('auth.signInWithGoogle')}</PillButton>
    </div>
    {process.env.NEXT_PUBLIC_APPLE_CLIENT_ID ? <div className="flex flex-col">
      {/* eslint-disable-next-line local/max-button-words -- Apple's approved sign-in wording labels the browser action. */}
      <PillButton brand="apple" variant="ghost" leadingIcon={<AppleSignInLogo height={SIGN_IN_BUTTON_HEIGHT} />} disabled={disabled}
        loading={isAppleLoading} onClick={onSignInWithApple}>{t('auth.signInWithApple')}</PillButton>
    </div> : null}
    {!isOnline && <p className="text-sm text-[var(--fg-3)]">{t('auth.googleOffline')}</p>}
    {error && <p role="alert" className="text-sm text-[var(--status-bad-text)]">{error}</p>}
  </>
}

const LEGAL_LINK_CLASS_WITH_FOCUS_ROOM = '-mx-1 px-1 whitespace-nowrap text-[var(--fg-2)] underline hover:text-[var(--fg-1)]'

/** The legal consent line: the one place a person agrees to anything. */
export function LoginLegalConsent({ t }: Readonly<{ t: ReturnType<typeof useTranslations> }>) {
  return (
    <p className="text-xs leading-[2.5] text-[var(--fg-3)]">
      {t.rich('auth.legalConsent', {
        terms: (chunks) => <Link href="/about" className={LEGAL_LINK_CLASS_WITH_FOCUS_ROOM}>{chunks}</Link>,
        privacy: (chunks) => <Link href="/about" className={LEGAL_LINK_CLASS_WITH_FOCUS_ROOM}>{chunks}</Link>,
      })}
    </p>
  )
}

export function EmailStep({ email, emailFocusRequest, onEmailChange, isSubmitting, isGoogleLoading, isAppleLoading = false, isOnline,
  canSubmitTurnstile, turnstileWidget, errorKey, errorMessage, fieldError: backendFieldError, onSendCode, onSignInWithGoogle, onSignInWithApple, t, sendCodeLabel }: Readonly<EmailStepProps>) {
  const isBusy = isSubmitting || isGoogleLoading || isAppleLoading
  const { field: fieldError, provider: googleError, send: sendError } = deriveLoginEmailErrors({ isOnline, fieldError: backendFieldError, errorKey, errorMessage })
  return (
    <div data-testid="login-email-step-stack" className="flex flex-col gap-6">
      <KeyboardRevealGroup testID="login-field-action"><form noValidate className="flex flex-col gap-6" onSubmit={(event) => { event.preventDefault(); onSendCode() }}>
        <Input label={t('auth.email')} value={email} onChange={onEmailChange} kind="email" name="email" focusRequest={emailFocusRequest}
          autoComplete="email" placeholder={t('auth.emailPlaceholder')}
          disabled={isBusy} error={fieldError ?? undefined} />
        {turnstileWidget}
        <div className="flex flex-col gap-3">
          {!isOnline && <LoginOfflineNotice t={t} />}
          {sendError && <p role="alert" className="text-sm text-[var(--status-bad-text)]">{sendError}</p>}
          <PillButton disabled={isBusy || !email.trim() || !isOnline || !canSubmitTurnstile} loading={isSubmitting}>
            {sendCodeLabel ?? t('auth.sendCode')}
          </PillButton>
        </div>
      </form></KeyboardRevealGroup>
      <div aria-hidden className="flex items-center gap-3">
        <span className="h-px flex-1 bg-[var(--hairline)]" />
        <span className="font-mono text-xs text-[var(--fg-3)]">{t('auth.orContinueWith')}</span>
        <span className="h-px flex-1 bg-[var(--hairline)]" />
      </div>
      <div className="flex flex-col gap-2">
        <LoginProviderActions disabled={isBusy || !isOnline} isGoogleLoading={isGoogleLoading} isAppleLoading={isAppleLoading} isOnline={isOnline}
          error={googleError} onSignInWithGoogle={onSignInWithGoogle} onSignInWithApple={onSignInWithApple} t={t} />
      </div>
      <LoginLegalConsent t={t} />
    </div>
  )
}
