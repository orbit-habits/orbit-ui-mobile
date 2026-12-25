'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { SUPPORT_SUBJECT_OPTIONS, type SupportSubjectId } from '@orbit/shared/utils'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { Answers } from '@/components/kit/answers'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { SupportReplyEmail } from './support-reply-email'

export interface SupportFlowProps {
  step: 'subject' | 'message'
  email: string
  emailPending?: boolean
  subject: SupportSubjectId | null
  message: string
  appVersion: string | null
  messageMaxLength: number
  messageOverLimitHint: string | null
  validationMessage: string | null
  error: string | null
  subjectError: string | null
  messageError: string | null
  isSending: boolean
  isOnline: boolean
  disabledReason: string | null
  messageFocusRequest: number
  subjectFocusRequest: number
  onSubjectSelect: (next: SupportSubjectId, via?: 'arrow') => void
  onMessageChange: (next: string) => void
  onMessageBlur: () => void
  onSend: () => void
  onEdit: () => void
  onBack: () => void
  onClose: () => void
}

const SUBJECT_WORD: Record<SupportSubjectId, string> = { problem: 'profile.help.problem', billing: 'profile.help.billing', account: 'profile.help.account', other: 'profile.help.other' }

/** The support request as one sentence: the subject is its word and the message waits on the desk. A failure is a page of its own, with the message kept. */
export function SupportFlow(props: Readonly<SupportFlowProps>) {
  const t = useTranslations()
  const subjectBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (props.subjectFocusRequest > 0) subjectBox.current?.querySelector<HTMLElement>('[role="radio"]')?.focus()
  }, [props.subjectFocusRequest])
  useProfileFlowTracking('support_request', props.error ? 'failed' : 'sentence', 2)
  const firstFocus = () => {
    const screen = subjectBox.current?.closest('[data-flow-screen]')
    return props.subject ? screen?.querySelector<HTMLElement>('textarea') : subjectBox.current?.querySelector<HTMLElement>('[role="radio"]')
  }
  const top = <TopBar onBack={props.onClose} backLabel={t('common.back')} />
  if (props.error) {
    return (
      <FlowScreen label={t('profile.support.title')} onDismiss={props.onClose}>
        <MomentScreen announce="alert" top={top} scene={PROFILE_SCENES.helpFail} title={t('profile.help.failTitle')} line={props.validationMessage ?? t('profile.support.failureBody')} ways={<><PillButton loading={props.isSending} focusableWhenLoading onClick={props.onSend}>{t('profile.support.retry')}</PillButton><PillButton variant="ghost" disabled={props.isSending} onClick={props.onEdit}>{t('profile.support.editMessage')}</PillButton></>} />
      </FlowScreen>
    )
  }
  const chosen = SUPPORT_SUBJECT_OPTIONS.find((option) => option.id === props.subject)
  return (
    <FlowScreen label={t('profile.support.title')} onDismiss={props.onClose} initialFocus={firstFocus}>
      <SentenceScreen
        top={top}
        scene={PROFILE_SCENES.help}
        sentence={(
          <Sentence>
            {t('profile.help.lead')}{' '}
            {chosen ? <SentenceWord label={t('profile.support.subject')} active end="." onPress={() => undefined}>{t(SUBJECT_WORD[chosen.id])}</SentenceWord> : <SentenceQuestion>{t('profile.support.subject')}</SentenceQuestion>}
          </Sentence>
        )}
        desk={(
          <Desk ways={<PillButton loading={props.isSending} disabled={props.isSending || !props.isOnline} focusableWhenLoading hint={props.disabledReason ?? undefined} onClick={props.onSend}>{t('profile.support.send')}</PillButton>}>
            <div ref={subjectBox}>
              <Answers label={t('profile.support.subject')} required value={props.subject} options={SUPPORT_SUBJECT_OPTIONS.map((option) => ({ value: option.id, label: t(option.optionKey), disabled: props.isSending }))} onChange={props.onSubjectSelect} />
            </div>
            {props.subjectError ? <ErrorText>{props.subjectError}</ErrorText> : null}
            <Input label={t('profile.support.message')} hideLabel required name="message" value={props.message} onChange={props.onMessageChange} placeholder={t('profile.support.messagePlaceholder')} disabled={props.isSending} error={props.messageError ?? undefined} hint={props.messageError ? undefined : props.messageOverLimitHint ?? undefined} maxLength={props.messageMaxLength} autoComplete="off" multiline rows={4} focusRequest={props.messageFocusRequest} onBlur={props.onMessageBlur} />
            {props.email || props.emailPending ? <SupportReplyEmail email={props.email} /> : null}
            {props.appVersion ? <Caption>{t('profile.support.versionIncluded', { version: props.appVersion })}</Caption> : null}
            {props.isOnline ? null : <p role="status" className="k-cap">{t('profile.support.offlineReason')}</p>}
          </Desk>
        )}
      />
    </FlowScreen>
  )
}

/** The guided support surface: the sentence, then the page that says the message arrived. */
export function SupportGuided({ sent, onOpenAbout, onDismissResult, ...flow }: Readonly<SupportFlowProps & { sent: boolean; onOpenAbout: () => void; onDismissResult: () => void }>) {
  const t = useTranslations()
  if (!sent) return <SupportFlow {...flow} />
  return (
    <FlowScreen label={t('profile.support.title')} onDismiss={onDismissResult}>
      <MomentScreen announce="status" scene={PROFILE_SCENES.helpSent} title={t('profile.support.success')} line={t('profile.support.successHint', { email: flow.email })} ways={<PillButton onClick={onOpenAbout}>{t('common.done')}</PillButton>} />
    </FlowScreen>
  )
}
