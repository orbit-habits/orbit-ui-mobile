import { useEffect, useRef } from 'react'
import { AccessibilityInfo, findNodeHandle, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { SUPPORT_SUBJECT_OPTIONS, type SupportSubjectId } from '@orbit/shared/utils'
import { SupportReplyEmail } from '@/components/support-reply-email'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Answers } from '@/components/kit/answers'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { RetryWay } from '@/components/kit/ways'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { TopBar } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { PillButton } from '@/components/ui/pill-button'
import { useKeyboardOpen } from '@/lib/use-keyboard-open'

export interface SupportFlowProps {
  email: string
  emailPending?: boolean
  onEmailRetry?: () => void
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
  onSubjectSelect: (next: SupportSubjectId) => void
  onMessageChange: (next: string) => void
  onMessageBlur: () => void
  onSend: () => void
  onEdit: () => void
  onClose: () => void
}

const SUBJECT_WORD: Record<SupportSubjectId, string> = { problem: 'profile.help.problem', billing: 'profile.help.billing', account: 'profile.help.account', other: 'profile.help.other' }

/** The support request as one sentence: the subject is its word and the message waits on the desk. A failure is a page of its own, with the message kept. */
export function SupportFlow(props: Readonly<SupportFlowProps>) {
  const { t } = useTranslation()
  const typing = useKeyboardOpen()
  useProfileFlowTracking('support_request', props.error ? 'failed' : 'sentence', 2)
  const subjectBox = useRef<View>(null)
  useEffect(() => {
    const handle = props.subjectFocusRequest > 0 ? findNodeHandle(subjectBox.current) : null
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle)
  }, [props.subjectFocusRequest])
  const top = <TopBar onBack={props.onClose} backLabel={t('common.back')} />
  if (props.error) {
    return (
      <FlowScreen presentation="route" label={t('profile.support.title')} onDismiss={props.onClose}>
        <MomentScreen announce="alert" top={top} scene={PROFILE_SCENES.helpFail} title={t('profile.help.failTitle')} line={props.validationMessage ?? t('profile.support.failureBody')} ways={<><RetryWay label={t('profile.support.retry')} loading={props.isSending} onRetry={props.onSend} /><PillButton variant="ghost" disabled={props.isSending} onPress={props.onEdit}>{t('profile.support.editMessage')}</PillButton></>} />
      </FlowScreen>
    )
  }
  const chosen = SUPPORT_SUBJECT_OPTIONS.find((option) => option.id === props.subject)
  return (
    <FlowScreen presentation="route" label={t('profile.support.title')} onDismiss={props.onClose}>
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
          <Desk ways={<PillButton loading={props.isSending} disabled={props.isSending || !props.isOnline} hint={props.disabledReason ?? (props.isOnline ? undefined : t('profile.support.offlineReason'))} onPress={props.onSend}>{t('profile.support.send')}</PillButton>}>
            <View ref={subjectBox} collapsable={false}>
              <Answers label={t('profile.support.subject')} value={props.subject} options={SUPPORT_SUBJECT_OPTIONS.map((option) => ({ value: option.id, label: t(option.optionKey), disabled: props.isSending }))} onChange={props.onSubjectSelect} />
            </View>
            {props.subjectError ? <ErrorText>{props.subjectError}</ErrorText> : null}
            <Input label={t('profile.support.message')} hideLabel required value={props.message} onChange={props.onMessageChange} placeholder={t('profile.support.messagePlaceholder')} disabled={props.isSending} error={props.messageError ?? undefined} hint={props.messageError ? undefined : props.messageOverLimitHint ?? undefined} maxLength={props.messageMaxLength} multiline rows={3} autoComplete="off" focusRequest={props.messageFocusRequest} onBlur={props.onMessageBlur} />
            {!typing && (props.email || props.emailPending) ? <SupportReplyEmail email={props.email} /> : null}
            {!typing && props.onEmailRetry ? <InlineLoadError message={t('profile.support.accountError')} onRetry={props.onEmailRetry} /> : null}
            {!typing && props.appVersion ? <Caption>{t('profile.support.versionIncluded', { version: props.appVersion })}</Caption> : null}
            {props.isOnline || typing ? null : <Caption>{t('profile.support.offlineReason')}</Caption>}
          </Desk>
        )}
      />
    </FlowScreen>
  )
}

/** The guided support surface: the sentence, then the page that says the message arrived. */
export function SupportGuided({ sent, onDone, onDismissResult, ...flow }: Readonly<SupportFlowProps & { sent: boolean; onDone: () => void; onDismissResult: () => void }>) {
  const { t } = useTranslation()
  if (!sent) return <SupportFlow {...flow} />
  return (
    <FlowScreen presentation="route" label={t('profile.support.title')} onDismiss={onDismissResult}>
      <MomentScreen announce="status" scene={PROFILE_SCENES.helpSent} title={t('profile.support.success')} line={t('profile.support.successHint', { email: flow.email })} ways={<PillButton onPress={onDone}>{t('common.done')}</PillButton>} />
    </FlowScreen>
  )
}
