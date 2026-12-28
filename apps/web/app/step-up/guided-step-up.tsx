'use client'

import { useLayoutEffect, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { formatStepUpCountdown, getStepUpFlowProgress, type GuidedStepUpChallengeState, type GuidedStepUpState, type StepUpOperation } from '@orbit/shared/utils'
import { FlowShell } from '@/components/shell/flow-shell'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { useProfile } from '@/hooks/use-profile'
import { OtpInput } from '@/components/ui/otp-input'
import { PillButton } from '@/components/ui/pill-button'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { useDateFormat } from '@/hooks/use-date-format'
import { captureGuidedFlowCompleted } from '@/lib/posthog'

const COUNTDOWN_CLASS = 'text-xs leading-[1.5] tabular-nums text-[var(--fg-3)]'

interface GuidedStepUpView {
  step: 'code' | 'expired' | 'exhausted' | 'done'
  question: string
  line: string
  back?: { label: string; onPress: () => void }
  primary?: { label: string; onPress: () => void; loading?: boolean }
  figure?: string
  body: ReactNode
}

type Translate = ReturnType<typeof useTranslations>

function GuidedStepUpResend({ cooldownSeconds, requesting, onResend, t }: Readonly<{ cooldownSeconds: number; requesting: boolean; onResend: () => void; t: Translate }>) {
  if (cooldownSeconds > 0) return <p data-resend-countdown="" className={COUNTDOWN_CLASS}>{t('cooldown', { time: formatStepUpCountdown(cooldownSeconds) })}</p>
  return <PillButton variant="ghost" size="sm" loading={requesting} onClick={onResend}>{t('resend')}</PillButton>
}

function closedCopy(state: GuidedStepUpChallengeState, t: Translate): { question: string; line: string } | null {
  if (state.spent) return { question: t('spentTitle'), line: t('spentBody') }
  return state.expired ? { question: t('expiredTitle'), line: t('expiredBody') } : null
}

function challengeView(state: GuidedStepUpChallengeState, t: Translate, backLabel: string): GuidedStepUpView {
  const { checking, requesting } = state
  const closed = closedCopy(state, t)
  const waits = state.spent && state.cooldownSeconds > 0
  return {
    step: closed ? 'expired' : 'code',
    question: closed?.question ?? t('codeLabel'),
    line: closed?.line ?? t('body', { email: state.email }),
    back: checking ? undefined : { label: backLabel, onPress: state.onCancel },
    primary: closed
      ? waits ? undefined : { label: t('resend'), onPress: state.onResend, loading: requesting }
      : { label: t('confirm'), onPress: state.onConfirm, loading: checking },
    body: <>
      <OtpInput id="step-up-code" value={state.code} onChange={state.onCodeChange} error={state.otpError} focusRequest={state.codeFocusRequest} hint={closed ? undefined : t('codeHint')} disabled={checking || Boolean(closed)} autoFocus={!closed} label={t('codeLabel')} />
      {closed && !waits ? null : <GuidedStepUpResend cooldownSeconds={state.cooldownSeconds} requesting={requesting} onResend={state.onResend} t={t} />}
      {state.requestError ? <p role="alert" className="text-sm text-[var(--status-bad-text)]">{state.requestError}</p> : null}
      <Caption>{t('neverShare')}</Caption>
    </>,
  }
}

function exhaustedView(state: Extract<GuidedStepUpState, { kind: 'exhausted' }>, t: Translate): GuidedStepUpView {
  return {
    step: 'exhausted', question: t('exhaustedTitle'),
    line: state.serverLock ? t('lockedNotice', { time: formatStepUpCountdown(state.lockSeconds ?? 0) }) : t('exhaustedNotice'),
    back: { label: state.backLabel, onPress: state.onBack },
    figure: state.lockSeconds === null ? undefined : formatStepUpCountdown(state.lockSeconds),
    body: <Caption>{t('neverShare')}</Caption>,
  }
}

function successView(state: Extract<GuidedStepUpState, { kind: 'success' }>, t: Translate, titleDate: string): GuidedStepUpView {
  return {
    step: 'done', question: t('successTitle', { date: titleDate }), line: t('successBody'), primary: { label: t('signOut'), onPress: state.onSignOut },
    body: state.showProNotice ? <Caption>{t('successPro', { date: state.deletionDate })}</Caption> : null,
  }
}

function describeView(state: GuidedStepUpState, t: Translate, backLabel: string, displayDateNumeric: (value: string | null) => string): GuidedStepUpView {
  if (state.kind === 'success') return successView(state, t, displayDateNumeric(state.scheduledAt))
  return state.kind === 'exhausted' ? exhaustedView(state, t) : challengeView(state, t, backLabel)
}

/**
 * The step-up as the code question of the flow that asked for it: the centred question, the back arrow and the progress, with no mascot.
 * Every state renders through one flow frame, so one run reports its steps once and a confirmed deletion is never reported as left.
 */
export function GuidedStepUp({ operation, state }: Readonly<{ operation: StepUpOperation; state: GuidedStepUpState }>) {
  const t = useTranslations('stepUp')
  const translate = useTranslations()
  const { displayDateNumeric } = useDateFormat()
  const { profile } = useProfile()
  const view = describeView(state, t, translate('common.back'), displayDateNumeric)
  const { flow, position, total } = getStepUpFlowProgress(operation)
  const closed = state.kind === 'success'
  useProfileFlowTracking(flow, view.step, total)
  useLayoutEffect(() => {
    // WHY: a layout effect runs before the passive cleanup of the flow frame, so its tracker reads a completed run, not an abandoned one. https://react.dev/reference/react/useLayoutEffect
    if (closed) captureGuidedFlowCompleted(flow, total, false)
  }, [closed, flow, total])
  const done = view.step === 'done'
  const title = done ? translate('profile.bye.doneTitle', { name: profile?.name ?? '' }) : view.question
  const line = done ? `${view.question}. ${view.line}` : view.line
  const exhausted = view.step === 'exhausted'
  const scene = exhausted ? PROFILE_SCENES.codeOver : done ? PROFILE_SCENES.bye : PROFILE_SCENES.code
  const destructive = operation === 'delete'
  return (
    <FlowShell mode="full">
      <div data-guided-step-up="" data-step={position} className="flex h-full w-full flex-col pb-[var(--safe-bottom)] pt-[var(--safe-top)]">
        <UpdateAvailableBanner inset={false} />
        <MomentScreen
          top={view.back && !exhausted ? <TopBar onBack={view.back.onPress} backLabel={view.back.label} /> : undefined}
          scene={scene}
          figure={view.figure}
          title={title}
          line={line}
          ways={(
            <>
              {view.primary ? <PillButton variant={destructive && view.step === 'code' ? 'destructive' : 'primary'} loading={view.primary.loading} focusableWhenLoading onClick={view.primary.onPress}>{view.primary.label}</PillButton> : null}
              {view.step === 'code' && view.back ? <PillButton variant="ghost" onClick={view.back.onPress}>{translate('stepUp.cancel')}</PillButton> : null}
              {exhausted && view.back ? <PillButton variant="ghost" onClick={view.back.onPress}>{view.back.label}</PillButton> : null}
            </>
          )}
        >
          {view.body}
        </MomentScreen>
      </div>
    </FlowShell>
  )
}
