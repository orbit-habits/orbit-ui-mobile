import { useLayoutEffect, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { formatStepUpCountdown, getStepUpFlowProgress, type StepUpOperation } from '@orbit/shared/utils'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { useProfile } from '@/hooks/use-profile'
import { OtpInput } from '@/components/ui/otp-input'
import { PillButton } from '@/components/ui/pill-button'
import { useDateFormat } from '@/hooks/use-date-format'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type StepUpTokens = ReturnType<typeof createTokensV2>

interface GuidedStepUpView {
  step: 'code' | 'expired' | 'exhausted' | 'done'
  question: string
  line: string
  back?: { label: string; onPress: () => void }
  primary?: { label: string; onPress: () => void; loading?: boolean }
  figure?: string
  body: ReactNode
}

export interface GuidedStepUpChallengeState {
  kind: 'challenge'
  checking: boolean
  code: string
  /** Set by a short submit. Absent, a field error takes the focus. */
  codeFocusRequest: number | undefined
  cooldownSeconds: number
  email: string
  expired: boolean
  onCancel: () => void
  onCodeChange: (value: string) => void
  onConfirm: () => void
  onResend: () => void
  otpError?: string
  requestError: string | null
  requesting: boolean
}

export type GuidedStepUpState =
  | GuidedStepUpChallengeState
  | { kind: 'exhausted'; backLabel: string; lockSeconds: number | null; onBack: () => void }
  | {
      kind: 'success'
      /** The instant the server set. The title shows it as a numeric date: the long date takes a third line at 320. */
      scheduledAt: string | null
      deletionDate: string
      showProNotice: boolean
      onSignOut: () => void
    }

function GuidedStepUpResend({ cooldownSeconds, requesting, onResend, t, tokens }: Readonly<{ cooldownSeconds: number; requesting: boolean; onResend: () => void; t: TFunction; tokens: StepUpTokens }>) {
  if (cooldownSeconds > 0) return <Text testID="resend-countdown" style={[styles.countdown, { color: tokens.fg3 }]}>{t('stepUp.cooldown', { time: formatStepUpCountdown(cooldownSeconds) })}</Text>
  return <PillButton variant="ghost" size="sm" loading={requesting} onPress={onResend}>{t('stepUp.resend')}</PillButton>
}

function challengeView(state: GuidedStepUpChallengeState, t: TFunction, tokens: StepUpTokens): GuidedStepUpView {
  const { checking, expired, requesting } = state
  return {
    step: expired ? 'expired' : 'code',
    question: expired ? t('stepUp.expiredTitle') : t('stepUp.codeLabel'),
    line: expired ? t('stepUp.expiredBody') : t('stepUp.body', { email: state.email }),
    back: checking ? undefined : { label: t('common.back'), onPress: state.onCancel },
    primary: expired ? { label: t('stepUp.resend'), onPress: state.onResend, loading: requesting } : { label: t('stepUp.confirm'), onPress: state.onConfirm, loading: checking },
    body: <>
      <View style={styles.stretch}><OtpInput value={state.code} onChange={state.onCodeChange} error={state.otpError} focusRequest={state.codeFocusRequest} hint={expired ? undefined : t('stepUp.codeHint')} disabled={checking || expired} autoFocus={!expired} label={t('stepUp.codeLabel')} /></View>
      {expired ? null : <GuidedStepUpResend cooldownSeconds={state.cooldownSeconds} requesting={requesting} onResend={state.onResend} t={t} tokens={tokens} />}
      {state.requestError ? <ErrorText>{state.requestError}</ErrorText> : null}
      <Caption>{t('stepUp.neverShare')}</Caption>
    </>,
  }
}

function exhaustedView(state: Extract<GuidedStepUpState, { kind: 'exhausted' }>, t: TFunction): GuidedStepUpView {
  return {
    step: 'exhausted', question: t('stepUp.exhaustedTitle'), line: t('stepUp.exhaustedNotice'), back: { label: state.backLabel, onPress: state.onBack },
    figure: state.lockSeconds === null ? undefined : formatStepUpCountdown(state.lockSeconds),
    body: <Caption>{t('stepUp.neverShare')}</Caption>,
  }
}

function successView(state: Extract<GuidedStepUpState, { kind: 'success' }>, t: TFunction, tokens: StepUpTokens, titleDate: string): GuidedStepUpView {
  return {
    step: 'done', question: t('stepUp.successTitle', { date: titleDate }), line: t('stepUp.successBody'), primary: { label: t('stepUp.signOut'), onPress: state.onSignOut },
    body: state.showProNotice ? <Caption>{t('stepUp.successPro', { date: state.deletionDate })}</Caption> : null,
  }
}

function describeView(state: GuidedStepUpState, t: TFunction, tokens: StepUpTokens, displayDateNumeric: (value: string | null) => string): GuidedStepUpView {
  if (state.kind === 'success') return successView(state, t, tokens, displayDateNumeric(state.scheduledAt))
  return state.kind === 'exhausted' ? exhaustedView(state, t) : challengeView(state, t, tokens)
}

/**
 * The step-up as the code question of the flow that asked for it: the centred question, the back arrow and the progress, with no mascot.
 * Every state renders through one flow frame, so one run reports its steps once and a confirmed deletion is never reported as left.
 */
export function GuidedStepUp({ operation, state }: Readonly<{ operation: StepUpOperation; state: GuidedStepUpState }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { displayDateNumeric } = useDateFormat()
  const { profile } = useProfile()
  const view = describeView(state, t, tokens, displayDateNumeric)
  const { flow, total } = getStepUpFlowProgress(operation)
  const closed = state.kind === 'success'
  useProfileFlowTracking(flow, view.step, total)
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the flow frame, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (closed) captureGuidedFlowCompleted(flow, total, false)
  }, [closed, flow, total])
  const done = view.step === 'done'
  const exhausted = view.step === 'exhausted'
  const scene = exhausted ? PROFILE_SCENES.codeOver : done ? PROFILE_SCENES.bye : PROFILE_SCENES.code
  return (
    <View testID="guided-step-up" style={[styles.root, { backgroundColor: tokens.bg }]}>
      <MomentScreen
        top={view.back && !exhausted ? <TopBar onBack={view.back.onPress} backLabel={view.back.label} /> : undefined}
        scene={scene}
        figure={view.figure}
        title={done ? t('profile.bye.doneTitle', { name: profile?.name ?? '' }) : view.question}
        line={done ? `${view.question}. ${view.line}` : view.line}
        ways={(
          <>
            {view.primary ? <PillButton variant={operation === 'delete' && view.step === 'code' ? 'destructive' : 'primary'} loading={view.primary.loading} onPress={view.primary.onPress}>{view.primary.label}</PillButton> : null}
            {view.step === 'code' && view.back ? <PillButton variant="ghost" onPress={view.back.onPress}>{t('stepUp.cancel')}</PillButton> : null}
            {exhausted && view.back ? <PillButton variant="ghost" onPress={view.back.onPress}>{view.back.label}</PillButton> : null}
          </>
        )}
      >
        {view.body}
      </MomentScreen>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  stretch: { alignSelf: 'stretch' },
  countdown: { fontFamily: 'Geist_400Regular', fontSize: 12, fontVariant: ['tabular-nums'], lineHeight: 18 },
})
