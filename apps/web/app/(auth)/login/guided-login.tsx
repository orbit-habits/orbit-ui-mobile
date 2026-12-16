'use client'

import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { SIGN_IN_BUTTON_HEIGHT } from '@orbit/shared/theme'
import { deriveLoginEmailErrors, getAuthCallbackErrorKey, getPendingAuthProvider, loginCodeLine, loginRefusalHint } from '@orbit/shared/utils'
import { useLayoutEffect, type ReactNode } from 'react'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { ErrorState } from '@/components/ui/error-state'
import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { PrimaryActionSlot } from '@/components/ui/primary-action-slot'
import { QuestionFlow } from '@/components/ui/question-flow'
import { Text } from '@/components/ui/text'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { LoginCodeField, LoginResend } from './code-step'
import { LoginLegalConsent, LoginProviderActions } from './email-step'
import type { LoginCallback } from './login-content'
import { LoginOfflineNotice, LoginValidationMessage, ReferralBanner } from './login-sections'
import type { useLoginFlow } from './use-login-flow'

type LoginFlow = ReturnType<typeof useLoginFlow>

interface GuidedLoginProps {
  flow: LoginFlow
  callback: LoginCallback | undefined
  callbackDismissed: boolean
  onDismissCallback: () => void
  canSubmitTurnstile: boolean
  turnstileWidget: ReactNode
}

function emailStep({ flow, callback, onDismissCallback, turnstileWidget }: GuidedLoginProps): FlowStepView & { footer: ReactNode } {
  const { t } = flow
  const pendingProvider = getPendingAuthProvider(callback)
  const isGoogleLoading = flow.isGoogleLoading || pendingProvider === 'google'
  const isAppleLoading = flow.isAppleLoading || pendingProvider === 'apple'
  const isBusy = flow.isSubmitting || isGoogleLoading || isAppleLoading
  const errors = deriveLoginEmailErrors({ isOnline: flow.isOnline, fieldError: flow.emailFieldError, errorKey: flow.errorKey, errorMessage: flow.errorMessage })
  const submit = () => {
    onDismissCallback()
    if (flow.email.trim()) void flow.sendCode()
    else flow.refuseEmptyEmail()
  }
  return {
    question: t('auth.email'),
    line: flow.fromOnboarding ? t('auth.line.plan', { count: flow.pendingHabitCount }) : null,
    free: (
      <div data-login-column="" className="mx-auto flex w-full flex-col gap-4 lg:max-w-[360px]">
        <form noValidate className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); submit() }}>
          <Input label={t('auth.email')} hideLabel value={flow.email} onChange={(email) => { onDismissCallback(); flow.setEmail(email) }} kind="email" name="email"
            focusRequest={flow.emailFocusRequest} autoComplete="email" minimumHeight={SIGN_IN_BUTTON_HEIGHT} placeholder={t('auth.emailPlaceholder')} disabled={isBusy}
            error={errors.field ?? undefined} onSubmit={submit} />
          {turnstileWidget}
          {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
          {errors.send ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{errors.send}</p> : null}
          <div data-login-continue="" className="flex flex-col">
            {/* eslint-disable-next-line local/max-button-words -- the onboarding Continue keeps the consequence of the flow-ending primary action, as DESIGN.md allows. */}
            <PillButton signInAction loading={flow.isSubmitting || flow.awaitsCheck} focusableWhenLoading hint={flow.isOnline ? undefined : t('auth.errors.offline')} onClick={submit}>
              {flow.fromOnboarding ? t('auth.onboarding.continue') : t('auth.sendCode')}
            </PillButton>
          </div>
        </form>
        <div aria-hidden data-login-divider="" className="flex items-center gap-3">
          <span className="h-px flex-1 bg-[var(--hairline)]" />
          <Text role="meta" fit="label">{t('auth.orContinueWith')}</Text>
          <span className="h-px flex-1 bg-[var(--hairline)]" />
        </div>
        <div data-login-providers="" className="flex flex-col gap-2 text-center">
          <LoginProviderActions disabled={isBusy || !flow.isOnline} isGoogleLoading={isGoogleLoading} isAppleLoading={isAppleLoading} isOnline={flow.isOnline}
            error={errors.provider} onSignInWithGoogle={() => { onDismissCallback(); flow.signInWithGoogle() }}
            onSignInWithApple={() => { onDismissCallback(); flow.signInWithApple() }} t={t} />
        </div>
      </div>
    ),
    footer: <LoginLegalConsent t={t} />,
  }
}

function codeStep({ flow, canSubmitTurnstile, turnstileWidget }: GuidedLoginProps): FlowStepView & { footer: ReactNode } {
  const { t } = flow
  const locked = flow.codeFailure === 'locked'
  const waiting = locked && flow.lockCountdown > 0
  const expired = flow.codeFailure === 'expired'
  const fieldError = flow.isOnline && !locked && !expired ? flow.codeFieldError ?? flow.errorMessage ?? undefined : undefined
  const code = flow.codeDigits.join('')
  return {
    question: t('auth.verificationCode'),
    line: loginCodeLine(t, { waiting, codeFailure: flow.codeFailure, lockCountdown: flow.lockCountdown, email: flow.email }),
    lineKey: waiting ? 'locked' : expired ? 'expired' : 'sent',
    free: (
      <div className="flex flex-col items-center gap-3 text-center">
        <form className="flex w-full flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void flow.verifyCode() }}>
          <LoginCodeField label={t('auth.verificationCode')} value={code} onChange={flow.onCodeChange} onBlur={flow.onCodeBlur}
            focusRequest={flow.codeFocusRequest} error={fieldError} hint={!fieldError && !locked && !expired ? t('auth.codeHint') : undefined}
            disabled={flow.isSubmitting || expired || waiting} expired={expired} />
          {turnstileWidget}
          {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
        </form>
        {flow.successMessage ? <p aria-hidden className="font-mono text-xs text-[var(--fg-3)]">{flow.successMessage}</p> : null}
        {waiting ? null : <LoginResend ready={flow.canResend || expired} countdown={flow.resendCountdown}
          disabled={!flow.isOnline || flow.isSubmitting || !canSubmitTurnstile} loading={flow.isResending} onResend={() => void flow.resendCode()} t={t} />}
        {locked ? <div role="status" className="w-full text-start"><CapacityNotice message={t('auth.errors.tooManyAttempts')} /></div> : null}
      </div>
    ),
    primary: waiting || expired ? undefined : {
      label: t('auth.verify'), onPress: () => void flow.verifyCode(),
      loading: (flow.isSubmitting && !flow.isResending) || flow.awaitsCheck, hint: loginRefusalHint(t, flow.isOnline, canSubmitTurnstile),
    },
    footer: null,
  }
}

/** Reports the run as completed once the code or the provider verified the person. */
export function useSignInCompletion(completed: boolean) {
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the QuestionFlow that unmounts, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (completed) captureGuidedFlowCompleted('sign_in', 2, false)
  }, [completed])
}

function GuidedCallbackFailure({ flow, provider, errorKey, onRetry }: Readonly<{ flow: LoginFlow; provider: LoginCallback['provider']; errorKey: LoginCallback['errorKey']; onRetry: () => void }>) {
  const { t } = flow
  return (
    <div data-callback-failure="" className="flex w-full flex-1 flex-col">
      <ErrorState fullSurface message={t(errorKey ?? getAuthCallbackErrorKey(provider))} action={
        <IconButton label={t('common.retry')} onClick={onRetry}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      } />
    </div>
  )
}

/**
 * Sign-in as a one-question flow: the email question, then the code question. The email step draws `Orbit Entrar`: the field, Continue, the `or` divider and the providers in one column of one width. Orbit is Parado and looks at the field in focus.
 * A failed provider callback shows its own state first. A cancel shows the email question with no error, because the person only left the provider.
 */
export function GuidedLogin(props: Readonly<GuidedLoginProps>) {
  const { flow, callback } = props
  const { t } = flow
  if (callback?.state === 'failed' && !props.callbackDismissed) return <GuidedCallbackFailure flow={flow} provider={callback.provider} errorKey={callback.errorKey} onRetry={props.onDismissCallback} />
  const coding = flow.step === 'code'
  const view = coding ? codeStep(props) : emailStep(props)
  const position = coding ? 2 : 1
  return (
    <div data-guided-login="" className="flex w-full flex-1 flex-col">
      {flow.referralCode ? <div className="mx-auto w-full max-w-[592px] px-4 pt-4"><ReferralBanner t={t} /></div> : null}
      <QuestionFlow
        flow="sign_in"
        stepKey={flow.step}
        position={position}
        total={2}
        direction={coding ? 1 : -1}
        progressLabel={t('habits.flow.progress', { position, total: 2 })}
        backLabel={t('auth.changeEmail')}
        onBack={coding && !flow.isSubmitting ? flow.backToEmail : undefined}
        question={view.question}
        line={view.line}
        lineKey={view.lineKey}
        options={view.options}
        primary={view.primary}
        footer={<>{view.footer}<LoginValidationMessage message={flow.validationGeneralError} isOnline={flow.isOnline} /></>}
      >
        {view.free}
      </QuestionFlow>
    </div>
  )
}

/** The account that came back: one centred block with Orbit in Parado and the one action into Hoje. */
export function GuidedAccountBack({ t, loading, continueAccount, errorMessage }: Readonly<{
  t: LoginFlow['t']; loading: boolean | undefined; continueAccount: () => void; errorMessage: string | null
}>) {
  const size = useStateMascotSize()
  return (
    <div data-account-back="" className="flex w-full max-w-[592px] flex-col items-center gap-6 px-4 py-4 text-center">
      <OrbitMascot size={size} />
      <div className="flex flex-col gap-3">
        <h1 className="orbit-flow-question text-balance font-display text-[28px] leading-[1.18] text-[var(--fg-1)] lg:text-[34px] lg:leading-[1.15]">{t('auth.accountBack.title')}</h1>
        <p role="status" className="text-base leading-6 text-[var(--fg-2)]">{t('auth.accountBack.body')}</p>
      </div>
      <PrimaryActionSlot><PillButton onClick={continueAccount} loading={loading}>{t('auth.accountBack.action')}</PillButton></PrimaryActionSlot>
      {errorMessage ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{errorMessage}</p> : null}
    </div>
  )
}
