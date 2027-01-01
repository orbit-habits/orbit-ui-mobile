'use client'

import { firstSession } from '@/lib/first-session'
import { getPendingAuthProvider, getAuthCallbackErrorKey, deriveLoginEmailErrors, loginCodeLine, loginRefusalHint, formatLoginCountdown } from '@orbit/shared/utils'
import type { AuthCallbackState } from '@orbit/shared/utils/auth-callback-failure'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { LazyMotion, domMin } from 'motion/react'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { FlowTop } from '@/components/kit/top-bar'
import { useGuidedRunTracking } from '@/hooks/use-guided-run-tracking'
import { RetryWay, Ways } from '@/components/kit/ways'
import { ErrorText, Lead } from '@/components/kit/words'
import { TurnstileWidget } from '@/components/auth/turnstile-widget'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { OnboardingBrand } from '@/components/onboarding/onboarding-moments'
import { useRouter } from 'next/navigation'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { useIsClient } from '@/hooks/use-is-client'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { LoginCodeField, LoginResend, LoginWrongCodeCountdown } from './code-step'
import { LoginLegalConsent, LoginProviderActions } from './email-step'
import { LoginEmailSuggestion, LoginOfflineNotice, LoginValidationMessage } from './login-sections'
import { useLoginFlow } from './use-login-flow'

export interface LoginCallback {
  provider?: 'apple' | 'google'
  state: AuthCallbackState
  /** The text key of a failed callback, when the API named the cause. */
  errorKey?: string
  onContinue: () => void
  loading?: boolean
}

type LoginFlow = ReturnType<typeof useLoginFlow>

interface SignInProps {
  flow: LoginFlow
  callback: LoginCallback | undefined
  onDismissCallback: () => void
  canSubmitTurnstile: boolean
  turnstileWidget: ReactNode
  wide: boolean
  onClose?: () => void
}

/** Reports the run as completed once the code or the provider verified the person. */
export function useSignInCompletion(completed: boolean) {
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the screen that unmounts, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (completed) captureGuidedFlowCompleted('sign_in', 2, false)
  }, [completed])
}

type EmailForm = HTMLFormElement & { __orbitReady?: boolean; __orbitSubmittedEmail?: string }

function useEarlyEmail(flow: LoginFlow, submit: () => void) {
  const form = useRef<EmailForm>(null)
  const pending = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const element = form.current
    if (!element || element.__orbitReady) return
    element.__orbitReady = true
    const field = element.elements.namedItem('email')
    if (!(field instanceof HTMLInputElement)) return
    if (element.__orbitSubmittedEmail === field.value) pending.current = field.value
    delete element.__orbitSubmittedEmail
    if (field.value !== flow.email) flow.setEmail(field.value)
  })
  useEffect(() => {
    if (pending.current !== flow.email) return
    pending.current = undefined
    submit()
  }, [flow.email, submit])
  return form
}

/** The email screen of the sign-in. It is exported for the layout fixture. */
export function EmailScreen({ flow, callback, onDismissCallback, turnstileWidget, wide, onClose }: Readonly<SignInProps>) {
  const { t } = flow
  useEffect(() => {
    void firstSession?.open(flow.locale, flow.pendingHabitCount > 0, true)
  }, [flow.locale, flow.pendingHabitCount])
  const pendingProvider = getPendingAuthProvider(callback)
  const isGoogleLoading = flow.isGoogleLoading || pendingProvider === 'google'
  const isAppleLoading = flow.isAppleLoading || pendingProvider === 'apple'
  const isBusy = flow.isSubmitting || isGoogleLoading || isAppleLoading
  const errors = deriveLoginEmailErrors({ isOnline: flow.isOnline, fieldError: flow.emailFieldError, errorKey: flow.errorKey, errorMessage: flow.errorMessage })
  const [suggestionTaken, setSuggestionTaken] = useState(0)
  const submit = () => {
    onDismissCallback()
    if (flow.email.trim()) void flow.sendCode()
    else flow.refuseEmptyEmail()
  }
  const formRef = useEarlyEmail(flow, submit)
  const line = flow.signedOut ? t('auth.sessionSignedOut') : flow.fromOnboarding ? t('auth.line.plan', { count: flow.pendingHabitCount }) : flow.referralCode ? t('referral.loginBanner') : null
  const form = (
    <form ref={formRef} id="login-email-form" noValidate className={wide ? 'flex flex-col gap-3' : 'k-body flex flex-col gap-3'} onSubmit={(event) => { event.preventDefault(); submit() }}>
      <Input label={t('auth.email')} hideLabel value={flow.email} onChange={(email) => { onDismissCallback(); flow.setEmail(email) }} kind="email" name="email"
        focusRequest={flow.emailFocusRequest + suggestionTaken} autoComplete="email" enterKeyHint="next" placeholder={t('auth.emailPlaceholder')} disabled={isBusy} error={errors.field ?? undefined} onSubmit={submit} />
      <LoginEmailSuggestion email={flow.email} disabled={isBusy} onUse={(email) => { onDismissCallback(); flow.setEmail(email); setSuggestionTaken((taken) => taken + 1) }} t={t} />
      {turnstileWidget}
      {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
      {errors.send ? <p role="alert" className="k-err">{errors.send}</p> : null}
    </form>
  )
  const button = (
    <div>
      <PillButton size="sm" formId="login-email-form" loading={flow.isSubmitting || flow.awaitsCheck} focusableWhenLoading hint={flow.isOnline ? undefined : t('auth.errors.offline')}>
        {flow.fromOnboarding ? t('auth.onboarding.continue') : t('auth.sendCode')}
      </PillButton>
    </div>
  )
  const next = <Ways>{button}</Ways>
  const doors = (
    <>
      <p className="k-cap" aria-hidden="true">{t('auth.orContinueWith')}</p>
      <div className="k-doors">
        <LoginProviderActions disabled={isBusy || !flow.isOnline} isGoogleLoading={isGoogleLoading} isAppleLoading={isAppleLoading} isOnline={flow.isOnline}
          error={errors.provider} onSignInWithGoogle={() => { onDismissCallback(); void flow.signInWithGoogle() }}
          onSignInWithApple={() => { onDismissCallback(); void flow.signInWithApple() }} t={t} />
      </div>
      <LoginLegalConsent t={t} />
    </>
  )
  const title = flow.fromOnboarding ? t('auth.onboarding.title') : t('auth.email')
  if (wide) {
    return (
      <MomentScreen top={<OnboardingBrand />} max={60} title={title} line={line} scene={{ act: 'hello', options: { target: 'sky', size: 2.7, fy: 0.68 } }}>
        <div className="k-enter" style={{ width: 'min(290px, 100%)' }}>{form}{button}<div className="k-ways-in">{doors}</div></div>
      </MomentScreen>
    )
  }
  const scene = flow.fromOnboarding ? { act: 'beside', options: { target: 'sky', name: 'glass', thing: 1.9, size: 1.15, fy: 0.98 } } : { act: 'mail', options: { target: 'sky', way: 'out', size: 1.2, fy: 0.98 } }
  const top = <FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', { position: 1, total: 2 })} backLabel={t('auth.changeEmail')} closeLabel={t('common.close')} onClose={onClose} />
  return <SentenceScreen top={top} scene={scene} title={title} sentence={<>{line ? <div className="k-body"><Lead>{line}</Lead></div> : null}{form}{next}</>} desk={<Desk>{doors}</Desk>} />
}

/** The code screen of the sign-in. It is exported for the layout fixture. */
export function CodeScreen({ flow, canSubmitTurnstile, turnstileWidget, onClose }: Readonly<SignInProps>) {
  const { t } = flow
  const locked = flow.codeFailure === 'locked' || flow.codeFailure === 'blocked'
  const waiting = locked && flow.lockCountdown > 0
  const expired = flow.codeFailure === 'expired'
  const spent = flow.codeFailure === 'spent'
  const closed = expired || spent
  const fieldError = flow.isOnline && !locked && !closed ? flow.codeFieldError ?? flow.errorMessage ?? undefined : undefined
  const code = flow.codeDigits.join('')
  const hint = loginRefusalHint(t, flow.isOnline, canSubmitTurnstile)
  const codeLine = loginCodeLine(t, { waiting, codeFailure: flow.codeFailure, lockCountdown: flow.lockCountdown, email: flow.email,
    otherWays: { google: true, apple: Boolean(process.env.NEXT_PUBLIC_APPLE_CLIENT_ID) } })
  const resendIn = t('auth.resendIn', { time: formatLoginCountdown(flow.resendCountdown) })
  const codeHint = flow.canResend ? t('auth.codeHint') : `${t('auth.codeHint')} ${resendIn}`
  const ways = waiting || closed ? null : <PillButton formId="login-code-form" loading={(flow.isSubmitting && !flow.isResending) || flow.awaitsCheck} hint={hint}>{t('auth.verify')}</PillButton>
  const resend = <CodeResend flow={flow} spent={spent} expired={expired} resendIn={resendIn} canSubmitTurnstile={canSubmitTurnstile} />
  return (
    <MomentScreen top={<FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', { position: 2, total: 2 })} backLabel={t('auth.changeEmail')} closeLabel={t('common.close')}
      onBack={flow.isSubmitting ? undefined : flow.backToEmail} onClose={onClose} />} max={34} title={t('auth.verificationCode')}
      line={closed || flow.codeFailure === 'blocked' ? <span role="alert">{codeLine}</span> : codeLine}
      scene={fieldError ? { act: 'search', options: { target: 'sky', size: 1.4 } } : { act: 'mail', options: { target: 'sky', way: 'in', size: 1.35 } }}
      ways={<>{ways}{waiting ? null : resend}</>}>
      <form id="login-code-form" className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void flow.verifyCode() }}>
        <LoginCodeField label={t('auth.verificationCode')} value={code} onChange={flow.onCodeChange} onBlur={flow.onCodeBlur}
          focusRequest={flow.codeFocusRequest} error={fieldError} hint={!fieldError && !locked && !closed ? codeHint : undefined}
          disabled={flow.isSubmitting || closed || waiting} expired={closed} />
        <LoginWrongCodeCountdown error={fieldError} canResend={flow.canResend} countdown={flow.resendCountdown} t={t} />
        {turnstileWidget}
        {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
      </form>
      {flow.codeFailure === 'locked' ? <div role="status"><CapacityNotice message={t('auth.errors.tooManyAttempts')} /></div> : null}
    </MomentScreen>
  )
}

function CodeResend({ flow, spent, expired, resendIn, canSubmitTurnstile }: Readonly<{ flow: LoginFlow; spent: boolean; expired: boolean; resendIn: string; canSubmitTurnstile: boolean }>) {
  if (spent && !flow.canResend) return <p className="k-cap tabular-nums">{resendIn}</p>
  return <LoginResend ready={flow.canResend || expired} disabled={!flow.isOnline || flow.isSubmitting || !canSubmitTurnstile} loading={flow.isResending} onResend={() => void flow.resendCode()} t={flow.t} />
}

function CallbackFailure({ flow, provider, errorKey, onRetry }: Readonly<{ flow: LoginFlow; provider: LoginCallback['provider']; errorKey: LoginCallback['errorKey']; onRetry: () => void }>) {
  const { t } = flow
  return (
    <div data-callback-failure="" className="flex w-full flex-1 flex-col" role="alert">
      <MomentScreen title={t('auth.failTitle')} line={t(errorKey ?? getAuthCallbackErrorKey(provider))} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }}
        ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
    </div>
  )
}

function SignIn(props: Readonly<SignInProps>) {
  const { flow, callback } = props
  if (callback?.state === 'failed') return <CallbackFailure flow={flow} provider={callback.provider} errorKey={callback.errorKey} onRetry={props.onDismissCallback} />
  if (callback?.state === 'pending' && getPendingAuthProvider(callback)) {
    return <MomentScreen max={38} title={flow.t('auth.signingIn')} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }}><div aria-hidden="true" style={{ height: 60 }} /></MomentScreen>
  }
  return flow.step === 'code' ? <CodeScreen {...props} /> : <EmailScreen {...props} />
}

/** The login: the email screen with its desk of other ways in, the code screen and the account that came back. */
export function LoginContent({ callback }: Readonly<{ callback?: LoginCallback }>) {
  const flow = useLoginFlow(Boolean(callback))
  const wide = useViewportMatch('(min-width: 1024px)')
  const widthKnown = useIsClient()
  const router = useRouter()
  // WHY: a page opened with no earlier page has nothing to go back to, so the close leads to the start page. https://developer.mozilla.org/docs/Web/API/History/length
  const close = () => {
    if (flow.step === 'code') void firstSession?.challenge('magic_code', 'cancelled')
    if (window.history.length > 1) router.back(); else router.replace('/')
  }
  const [callbackDismissed, setCallbackDismissed] = useState(false)
  const account = Boolean(flow.accountBack) || callback?.state === 'account'
  useSignInCompletion(account || flow.signedIn)
  useGuidedRunTracking('sign_in', flow.step === 'code' ? 'code' : 'email', 2)
  const canSubmitTurnstile = !flow.turnstileSiteKey || Boolean(flow.turnstileToken)
  const turnstileWidget = flow.turnstileSiteKey && flow.isOnline
    ? <TurnstileWidget key={flow.turnstileResetKey} siteKey={flow.turnstileSiteKey} resetKey={flow.turnstileResetKey} onToken={flow.onTurnstileToken} onStateChange={flow.onTurnstileState} stackGap={12} />
    : null
  const effective = callbackDismissed && callback?.state === 'failed' ? undefined : callback
  const continueAccount = () => { if (callback?.state === 'account') callback.onContinue(); else void flow.continueAccount() }
  return (
    <LazyMotion features={domMin}>
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{flow.successMessage}</p>
      {/* WHY: the server draws the phone layout, as it does not know the width, so a window keeps it unseen until the scripts draw its own layout, and nothing moves: https://web.dev/articles/cls */}
      <div data-login="" className={`flex h-[calc(100dvh-var(--safe-top)-var(--safe-bottom))] min-h-0 w-full flex-col${widthKnown ? '' : ' min-[1024px]:invisible'}`}>
        {account ? (
          <MomentScreen title={flow.t('auth.accountBack.title')} line={flow.t('auth.accountBack.body')} scene={{ act: 'hello', options: { target: 'sky', size: 2 } }}
            ways={<PillButton onClick={continueAccount} loading={flow.isSubmitting || callback?.loading}>{flow.t('auth.accountBack.action')}</PillButton>}>
            {flow.errorMessage ? <ErrorText>{flow.errorMessage}</ErrorText> : null}
          </MomentScreen>
        ) : <SignIn flow={flow} callback={effective} onDismissCallback={() => setCallbackDismissed(true)} canSubmitTurnstile={canSubmitTurnstile} turnstileWidget={turnstileWidget} wide={wide} onClose={close} />}
        <LoginValidationMessage message={flow.validationGeneralError} isOnline={flow.isOnline} />
      </div>
    </LazyMotion>
  )
}
