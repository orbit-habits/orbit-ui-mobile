import { firstSession } from '@/lib/first-session'
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { AccessibilityInfo, View, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { SIGN_IN_BUTTON_HEIGHT } from '@orbit/shared/theme'
import { deriveLoginEmailErrors, getAuthCallbackErrorKey, getPendingAuthProvider, loginCodeLine, loginRefusalHint, formatLoginCountdown } from '@orbit/shared/utils'
import { useLoginFlow } from '@/app/use-login-flow'
import { TurnstileWidget } from '@/components/auth/turnstile-widget'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { FlowTop } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { FlowScreenFrame } from './login-frame'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { useGuidedRunTracking } from '@/hooks/use-guided-run-tracking'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { useKeyboardOpen } from '@/lib/use-keyboard-open'
import { useAuthStore } from '@/stores/auth-store'
import { RetryWay } from '@/components/kit/ways'
import { isAppleAuthConfigured } from '@/lib/apple-auth'
import { LoginCodeField, LoginResend, LoginWrongCodeCountdown, useBackToEmail } from './code-step'
import { LoginLegalConsent, LoginProviderActions } from './email-step'
import type { LoginCallback } from './login-content'
import { LoginEmailSuggestion, LoginOfflineNotice, LoginValidationMessage } from './login-sections'

type LoginFlow = ReturnType<typeof useLoginFlow>

interface Parts {
  flow: LoginFlow
  callback: LoginCallback | undefined
  onDismissCallback: () => void
  canSubmitTurnstile: boolean
  turnstileWidget: ReactNode
  top: ReactNode
}

const MAIL_SCENE: SceneSpec = { act: 'mail', options: { target: 'sky', way: 'out', size: 1.2, fy: 0.98 } }
const CODE_SCENE: SceneSpec = { act: 'mail', options: { target: 'sky', way: 'in', size: 1.35 } }
const WRONG_SCENE: SceneSpec = { act: 'search', options: { target: 'sky', size: 1.4 } }
const PLAN_SCENE: SceneSpec = { act: 'beside', options: { target: 'sky', name: 'glass', thing: 1.9, size: 1.15, fy: 0.98 } }
const WAIT_SCENE: SceneSpec = { act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }

function EmailScreen({ flow, callback, onDismissCallback, turnstileWidget, top }: Readonly<Parts>) {
  const { t } = flow
  useEffect(() => {
    void firstSession?.open(flow.locale, flow.plannedHabitCount > 0, true)
  }, [flow.locale, flow.plannedHabitCount])
  const pendingProvider = getPendingAuthProvider(callback)
  const isGoogleLoading = flow.isGoogleLoading || pendingProvider === 'google'
  const isAppleLoading = flow.isAppleLoading || pendingProvider === 'apple'
  const isBusy = flow.isSubmitting || isGoogleLoading || isAppleLoading
  const typing = useKeyboardOpen()
  const errors = deriveLoginEmailErrors({ isOnline: flow.isOnline, fieldError: flow.emailFieldError, errorKey: flow.errorKey, errorMessage: flow.errorMessage })
  const [suggestionTaken, setSuggestionTaken] = useState(0)
  const submit = () => {
    onDismissCallback()
    if (flow.email.trim()) void flow.sendCode()
    else flow.refuseEmptyEmail()
  }
  const sentence = (
    <View style={{ gap: 12 }}>
      {flow.fromOnboarding ? <Caption>{t('auth.line.plan', { count: flow.plannedHabitCount })}</Caption> : null}
      <Input label={t('auth.email')} hideLabel value={flow.email} onChange={(email) => { onDismissCallback(); flow.setEmail(email) }} placeholder={t('auth.emailPlaceholder')}
        kind="email" name="email" focusRequest={flow.emailFocusRequest + suggestionTaken} autoComplete="email" enterKeyHint="next" minimumHeight={SIGN_IN_BUTTON_HEIGHT} disabled={isBusy} onSubmit={submit} error={errors.field ?? undefined} />
      <LoginEmailSuggestion email={flow.email} disabled={isBusy} onUse={(email) => { onDismissCallback(); flow.setEmail(email); setSuggestionTaken((taken) => taken + 1) }} t={t} />
      {turnstileWidget}
      {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
      {errors.send ? <ErrorText>{errors.send}</ErrorText> : null}
      <View testID="login-continue" style={{ flexDirection: 'row' }}>
        <PillButton loading={flow.isSubmitting || flow.awaitsCheck} focusableWhenLoading hint={flow.isOnline ? undefined : t('auth.errors.offline')} onClick={submit}>
          {flow.fromOnboarding ? t('auth.onboarding.continue') : t('auth.sendCode')}
        </PillButton>
      </View>
    </View>
  )
  const desk = (
    <Desk note={t('auth.orContinueWith')}>
      <View testID="login-providers" style={{ gap: 8 }}>
        <LoginProviderActions disabled={isBusy || !flow.isOnline} isGoogleLoading={isGoogleLoading} isAppleLoading={isAppleLoading} isOnline={flow.isOnline}
          error={errors.provider} onSignInWithGoogle={() => { onDismissCallback(); void flow.signInWithGoogle() }}
          onSignInWithApple={() => { onDismissCallback(); void flow.signInWithApple() }} t={t} />
      </View>
      <LoginLegalConsent onOpenTerms={flow.openTerms} onOpenPrivacy={flow.openPrivacyPolicy} />
    </Desk>
  )
  return <SentenceScreen top={top} scene={flow.fromOnboarding ? PLAN_SCENE : MAIL_SCENE} title={t('auth.email')} sentence={sentence} desk={typing ? null : desk} />
}

function CodeBack({ onBackToEmail }: Readonly<{ onBackToEmail: () => void }>) {
  useBackToEmail(onBackToEmail)
  return null
}

function useCodeGap() {
  return useKeyboardOpen() ? 8 : 12
}

function CodeScreen({ flow, canSubmitTurnstile, turnstileWidget, top }: Readonly<Parts>) {
  const { t } = flow
  const gap = useCodeGap()
  const { locked, waiting, expired, spent, closed } = codeStepState(flow)
  const fieldError = flow.isOnline && !locked && !closed ? flow.codeFieldError ?? flow.errorMessage ?? undefined : undefined
  const sent = flow.successMessage
  const resendIn = t('auth.resendIn', { time: formatLoginCountdown(flow.resendCountdown) })
  const codeHint = flow.canResend ? t('auth.codeHint') : `${t('auth.codeHint')} ${resendIn}`
  useEffect(() => { if (sent) AccessibilityInfo.announceForAccessibility(sent) }, [sent])
  const line = loginCodeLine(t, { waiting, codeFailure: flow.codeFailure, lockCountdown: flow.lockCountdown, email: flow.email,
    otherWays: { google: true, apple: isAppleAuthConfigured() } })
  const sentence = (
    <View style={{ gap }}>
      {line ? <View accessibilityRole="alert" accessibilityLiveRegion="polite" testID={expired ? 'login-code-expired' : spent ? 'login-code-spent' : undefined}><Caption>{line}</Caption></View> : null}
      <LoginCodeField label={t('auth.verificationCode')} value={flow.codeDigits.join('')} onChange={flow.onCodeChange} onBlur={flow.onCodeBlur}
        focusRequest={flow.codeFocusRequest} error={fieldError} hint={!fieldError && !locked && !closed ? codeHint : undefined}
        disabled={flow.isSubmitting || closed || waiting} />
      <LoginWrongCodeCountdown error={fieldError} canResend={flow.canResend} countdown={flow.resendCountdown} t={t} />
      {turnstileWidget}
      {flow.isOnline ? null : <LoginOfflineNotice t={t} />}
      {flow.codeFailure === 'locked' ? <View accessibilityLiveRegion="polite"><CapacityNotice message={t('auth.errors.tooManyAttempts')} /></View> : null}
      {waiting ? null : <CodeWays flow={flow} expired={expired} spent={spent} resendIn={resendIn} canSubmitTurnstile={canSubmitTurnstile} />}
    </View>
  )
  return <><CodeBack onBackToEmail={flow.backToEmail} /><SentenceScreen top={top} scene={fieldError ? WRONG_SCENE : CODE_SCENE} title={t('auth.verificationCode')} sentence={sentence} desk={null} /></>
}

function codeStepState({ codeFailure, lockCountdown }: LoginFlow) {
  const locked = codeFailure === 'locked' || codeFailure === 'blocked'
  const expired = codeFailure === 'expired'
  const spent = codeFailure === 'spent'
  return { locked, waiting: locked && lockCountdown > 0, expired, spent, closed: expired || spent }
}

function CodeWays({ flow, expired, spent, resendIn, canSubmitTurnstile }: Readonly<{ flow: LoginFlow; expired: boolean; spent: boolean; resendIn: string; canSubmitTurnstile: boolean }>) {
  const { t } = flow
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
      {expired || spent ? null : (
        <PillButton loading={(flow.isSubmitting && !flow.isResending) || flow.awaitsCheck} hint={loginRefusalHint(t, flow.isOnline, canSubmitTurnstile)} onClick={() => void flow.verifyCode()}>{t('auth.verify')}</PillButton>
      )}
      {spent && !flow.canResend ? <Caption>{resendIn}</Caption> : <LoginResend ready={flow.canResend || expired}
        disabled={!flow.isOnline || flow.isSubmitting || !canSubmitTurnstile} loading={flow.isResending} onResend={() => void flow.resendCode()} t={t} />}
    </View>
  )
}

function CallbackFailure({ flow, provider, errorKey, onRetry }: Readonly<{ flow: LoginFlow; provider: LoginCallback['provider']; errorKey: LoginCallback['errorKey']; onRetry: () => void }>) {
  const { t } = flow
  return (
    <View testID="guided-callback-failure" style={{ flex: 1 }}>
      <MomentScreen announce="alert" title={t('auth.failTitle')} line={t(errorKey ?? getAuthCallbackErrorKey(provider))} scene={{ act: 'chain', options: { target: 'sky', state: 'cut' } }}
        ways={<RetryWay label={t('common.retry')} onRetry={onRetry} />} />
    </View>
  )
}

function AccountBack({ flow, loading, continueAccount }: Readonly<{ flow: LoginFlow; loading: boolean | undefined; continueAccount: () => void }>) {
  const { t } = flow
  return (
    <View testID="guided-account-back" style={{ flex: 1 }}>
      <MomentScreen title={t('auth.accountBack.title')} line={t('auth.accountBack.body')} scene={{ act: 'hello', options: { target: 'sky', size: 2 } }}
        // eslint-disable-next-line local/max-button-words -- the drawing words this action "View today's habits"
        ways={<PillButton loading={loading} onClick={continueAccount}>{t('auth.accountBack.action')}</PillButton>}>
        {flow.errorMessage ? <ErrorText>{flow.errorMessage}</ErrorText> : null}
      </MomentScreen>
    </View>
  )
}

function InviteScreen({ flow, onContinue }: Readonly<{ flow: LoginFlow; onContinue: () => void }>) {
  const { t } = flow
  return (
    <MomentScreen paper="moment" title={t('referral.loginTitle')} line={t('referral.loginBanner')} scene={{ act: 'present', options: { target: 'sky' } }}
      ways={<PillButton onClick={onContinue}>{t('onboarding.flow.continue')}</PillButton>} />
  )
}

function useSignInCompletion(completed: boolean) {
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the screen that unmounts, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (completed) captureGuidedFlowCompleted('sign_in', 2, false)
  }, [completed])
}

function useLoginTop(flow: LoginFlow, coding: boolean): ReactNode {
  const router = useRouter()
  const close = () => {
    if (flow.step === 'code') void firstSession?.challenge('magic_code', 'cancelled')
    if (router.canGoBack()) router.back(); else router.replace('/')
  }
  const progressLabel = flow.t('habits.flow.progress', { position: coding ? 2 : 1, total: 2 })
  return <FlowTop position={1} total={1} progressLabel={progressLabel} backLabel={flow.t('auth.changeEmail')} closeLabel={flow.t('common.close')}
    onBack={coding && !flow.isSubmitting ? flow.backToEmail : undefined} onClose={close} />
}

/** The sign-in surface: the invite, the account that came back, the wait for a provider, or the email and the code. */
export function GuidedLoginContent({ callback }: Readonly<{ callback?: LoginCallback }>) {
  const flow = useLoginFlow(Boolean(callback))
  const [callbackDismissed, setCallbackDismissed] = useState(false)
  const [inviteSeen, setInviteSeen] = useState(false)
  const callbackAccount = callback?.state === 'account'
  const signedIn = useAuthStore((state) => state.isAuthenticated)
  useSignInCompletion(Boolean(flow.accountBack) || callbackAccount || signedIn)
  useGuidedRunTracking('sign_in', flow.step === 'code' ? 'code' : 'email', 2)
  const coding = flow.step === 'code'
  const top = useLoginTop(flow, coding)
  if (flow.accountBack || callbackAccount) {
    return <FlowScreenFrame label={flow.t('auth.email')}><AccountBack flow={flow} loading={flow.isSubmitting || callback?.loading}
      continueAccount={() => { if (callbackAccount) callback.onContinue(); else void flow.continueAccount() }} /></FlowScreenFrame>
  }
  const turnstileWidget = flow.turnstileSiteKey && flow.isOnline
    ? <TurnstileWidget key={flow.turnstileResetKey} siteKey={flow.turnstileSiteKey} resetKey={flow.turnstileResetKey} onToken={flow.onTurnstileToken} onStateChange={flow.onTurnstileState} stackGap={12} />
    : null
  const parts: Parts = { flow, callback, onDismissCallback: () => setCallbackDismissed(true), canSubmitTurnstile: !flow.turnstileSiteKey || Boolean(flow.turnstileToken), turnstileWidget, top }
  let screen: ReactNode
  if (callback?.state === 'failed' && !callbackDismissed) screen = <CallbackFailure flow={flow} provider={callback.provider} errorKey={callback.errorKey} onRetry={parts.onDismissCallback} />
  else if (getPendingAuthProvider(callback) !== null && !callbackDismissed) screen = <MomentScreen title={flow.t('auth.signingIn')} max={38} scene={WAIT_SCENE} />
  else if (Platform.OS !== 'ios' && flow.showReferralBanner && !inviteSeen && !coding) screen = <InviteScreen flow={flow} onContinue={() => setInviteSeen(true)} />
  else screen = coding ? <CodeScreen {...parts} /> : <EmailScreen {...parts} />
  return (
    <FlowScreenFrame label={flow.t('auth.email')} testID="guided-login">
      {screen}
      <LoginValidationMessage message={flow.validationGeneralError} isOnline={flow.isOnline} />
    </FlowScreenFrame>
  )
}
