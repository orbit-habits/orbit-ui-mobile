'use client'

import { useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import { Answers } from '@/components/kit/answers'
import { Desk } from '@/components/kit/desk'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { FlowTop } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { useProfileFlowTracking } from '@/components/profile/use-profile-flow-tracking'
import type { ApiKeyCreateRequest, ApiKeyCreateResponse } from '@orbit/shared/types'
import { API_KEY_CREATE_QUESTION_KEYS, API_KEY_SCOPE_OPTIONS, apiKeyCreatePosition, apiKeyCreatePrimary, apiKeyTextStepIssue, markGuidedFlowCompleted, readApiKeyCreateSubmission, toggleApiKeyScope, type ApiKeyQuestionStep } from '@orbit/shared/utils'
import { apiKeyExpiryDay, apiKeyExpiryFirstDay, apiKeyExpiryFromDay, getApiKeyNameError, validateApiKeyExpiry } from '@orbit/shared/validation'
import { CheckRow } from '@/components/ui/check-row'
import { DateField } from '@/components/ui/date-field'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useAccountScopedState } from '@/hooks/use-session-reset'

export interface ApiKeyCreateFlowProps {
  scoped: boolean
  busy: boolean
  error: string | null
  isReadOnly: boolean
  onReadOnlyChange: (readOnly: boolean) => void
  expiresAt: string
  /** The account zone the expiry day is picked in; the device zone when the account has none. */
  timeZone?: string | null
  onExpiryChange: (value: string) => void
  createdKey: ApiKeyCreateResponse | null
  onCreate: (request: ApiKeyCreateRequest, onCreateGrantRequired: () => Promise<void>) => Promise<ApiKeyCreateResponse | null>
  onCreateGrantRequired: () => void
  onCreated: (createdKey: ApiKeyCreateResponse) => void
  onClose: () => void
}

function useKeyCopy(key: string) {
  const [state, setState] = useAccountScopedState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(key)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return { copy, copied: state === 'copied', failed: state === 'failed' }
}

/** The key, shown once, with its copy control. The chat card of a pending key holds it too. */
export function ApiKeyReveal({ createdKey }: Readonly<{ createdKey: Pick<ApiKeyCreateResponse, 'key'> }>) {
  const t = useTranslations()
  const { copy, copied, failed } = useKeyCopy(createdKey.key)
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="m-0 text-[13px] text-[var(--fg-3)]">{t('orbitMcp.keyCreatedWarning')}</p>
      <code className="block break-all font-mono text-[15px] leading-[22px] text-[var(--fg-1)]">{createdKey.key}</code>
      <PillButton variant="ghost" onClick={() => void copy()}>{copied ? t('orbitMcp.copied') : t('orbitMcp.copy')}</PillButton>
      {failed ? <ErrorText>{t('orbitMcp.keyCopyError')}</ErrorText> : null}
    </div>
  )
}

export function ApiKeyScopeList({ scopes, onChange, disabled, showQuestion }: Readonly<{ scopes: readonly string[]; onChange: (scopes: string[]) => void; disabled?: boolean; showQuestion?: boolean }>) {
  const t = useTranslations()
  const questionId = useId()
  const question = t('profile.apiKeys.scopeLabel')
  const list = (
    <fieldset aria-label={showQuestion ? undefined : question} aria-labelledby={showQuestion ? questionId : undefined} className="flex min-w-0 flex-col">
      {API_KEY_SCOPE_OPTIONS.map(({ scope, labelKey }) => (
        <CheckRow key={scope} selection label={t(labelKey)} checked={scopes.includes(scope)} disabled={disabled} onChange={(checked) => onChange(toggleApiKeyScope(scopes, scope, checked))} />
      ))}
    </fieldset>
  )
  if (!showQuestion) return list
  return (
    <div className="flex flex-col gap-2">
      <span id={questionId} className="text-sm font-medium text-[var(--fg-2)]">{question}</span>
      {list}
    </div>
  )
}

function useCreateFlowState(props: ApiKeyCreateFlowProps) {
  const [step, setStep] = useState<ApiKeyQuestionStep>('name')
  const [direction, setDirection] = useState<1 | -1>(1)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>([])
  const [nameFocus, setNameFocus] = useState(0)
  const [expiryFocus, setExpiryFocus] = useState(0)
  const { step: current, steps, index, next, previous } = apiKeyCreatePosition(step, props.scoped, Boolean(props.createdKey))
  const go = (target: ApiKeyQuestionStep, towards: 1 | -1) => { setDirection(towards); setStep(target) }
  const advance = () => { if (next) go(next, 1) }
  const back = previous ? () => go(previous, -1) : undefined
  return { step: current, steps, index, direction, name, setName, scopes, setScopes, nameFocus, setNameFocus, expiryFocus, setExpiryFocus, advance, back, go }
}

/** API key creation as a one-question flow: the place, the access, the scope of a scoped key, the expiry, then the key shown once. No mascot. The step-up stays. */
export function ApiKeyCreateFlow(props: Readonly<ApiKeyCreateFlowProps>) {
  const t = useTranslations()
  const flow = useCreateFlowState(props)
  const dismissGuard = useDismissGuard({
    isDirty: !props.createdKey && (flow.name !== '' || flow.scopes.length > 0 || props.expiresAt !== ''),
    onDismiss: props.onClose,
  })
  const close = props.createdKey ? props.onClose : dismissGuard.requestDismiss
  const dismiss = props.busy ? ignoreDismiss : (flow.back ?? close)

  async function submit(expiresAt: string) {
    if (props.busy) return
    const submission = readApiKeyCreateSubmission({ name: flow.name, scopes: flow.scopes, expiresAt, scoped: props.scoped })
    if (submission.kind === 'name') { flow.go('name', -1); return }
    if (submission.kind === 'expiry') { flow.setExpiryFocus((request) => request + 1); return }
    const continueInCodeQuestion = () => {
      markGuidedFlowCompleted('api_key_create')
      return Promise.resolve(props.onCreateGrantRequired())
    }
    const result = await props.onCreate(submission.request, continueInCodeQuestion)
    if (result) props.onCreated(result)
  }

  function continueFromText() {
    const issue = apiKeyTextStepIssue(flow.step === 'name' ? 'name' : 'scope', flow.name, flow.scopes)
    if (issue === 'name') flow.setNameFocus((request) => request + 1)
    else if (!issue) flow.advance()
  }

  const primary = describePrimary(flow, props, t, continueFromText, () => void submit(props.expiresAt))
  const { copy, copied, failed: copyFailed } = useKeyCopy(props.createdKey?.key ?? '')
  useProfileFlowTracking('api_key_create', flow.step, flow.steps.length)
  const top = (
    <FlowTop
      position={flow.index + 1}
      total={flow.steps.length}
      progressLabel={t('habits.flow.progress', { position: flow.index + 1, total: flow.steps.length })}
      onBack={props.busy ? undefined : flow.back}
      backLabel={t('common.back')}
      onClose={props.busy ? undefined : close}
      closeLabel={t('common.close')}
    />
  )
  return (
    <>
      <FlowScreen label={t(props.scoped ? 'profile.apiKeys.createScoped' : 'profile.apiKeys.create')} onDismiss={dismiss}>
        {flow.step === 'reveal' && props.createdKey ? (
          <MomentScreen
            top={top}
            scene={PROFILE_SCENES.keyMade}
            max={42}
            title={t('profile.keys.madeTitle')}
            line={t('orbitMcp.keyCreatedWarning')}
            ways={(
              <>
                <PillButton onClick={() => void copy()}>{copied ? t('orbitMcp.copied') : t('orbitMcp.copy')}</PillButton>
                <PillButton variant="ghost" onClick={props.onClose}>{t('orbitMcp.done')}</PillButton>
              </>
            )}
          >
            <code className="block break-all font-mono text-[15px] leading-[22px] text-[var(--fg-1)]">{props.createdKey.key}</code>
            {copyFailed ? <ErrorText>{t('orbitMcp.keyCopyError')}</ErrorText> : null}
          </MomentScreen>
        ) : (
          <SentenceScreen
            top={top}
            scene={PROFILE_SCENES.keyNew}
            title={t(API_KEY_CREATE_QUESTION_KEYS[flow.step])}
            desk={(
              <Desk ways={primary ? <PillButton disabled={primary.disabled} loading={primary.loading} focusableWhenLoading onClick={primary.onPress}>{primary.label}</PillButton> : null}>
                {describeOptions(flow, props, t, (expiresAt) => void submit(expiresAt))}
                <StepField flow={flow} props={props} onContinue={continueFromText} />
              </Desk>
            )}
          />
        )}
      </FlowScreen>
      <DiscardChangesSheet open={dismissGuard.showDiscardDialog} onKeepEditing={dismissGuard.cancelDismiss} onDiscard={dismissGuard.confirmDismiss} />
    </>
  )
}

function ignoreDismiss() {}

type FlowState = ReturnType<typeof useCreateFlowState>
type Translate = ReturnType<typeof useTranslations>

function describePrimary(flow: FlowState, props: ApiKeyCreateFlowProps, t: Translate, onContinue: () => void, onCreate: () => void) {
  const primary = apiKeyCreatePrimary(flow.step)
  if (!primary) return undefined
  const onPress = { continue: onContinue, create: onCreate, close: props.onClose }[primary.action]
  return { label: t(primary.labelKey), onPress, disabled: flow.step === 'scope' && flow.scopes.length === 0, ...(primary.action === 'create' ? { loading: props.busy } : {}) }
}

function describeOptions(flow: FlowState, props: ApiKeyCreateFlowProps, t: Translate, onNever: (expiresAt: string) => void) {
  if (flow.step === 'access') {
    const choose = (value: string, via?: 'arrow') => { if (via === 'arrow') return; props.onReadOnlyChange(value === 'read'); flow.advance() }
    return <Answers label={t(API_KEY_CREATE_QUESTION_KEYS.access)} value={props.isReadOnly ? 'read' : 'write'} options={[{ value: 'read', label: t('orbitMcp.permReadOnly') }, { value: 'write', label: t('orbitMcp.permReadWrite') }]} onChange={choose} />
  }
  if (flow.step !== 'expiry') return undefined
  return <Answers label={t(API_KEY_CREATE_QUESTION_KEYS.expiry)} value={props.expiresAt === '' ? 'never' : null} options={[{ value: 'never', label: t('common.never'), disabled: props.busy }]} onChange={(_value, via) => { if (via === 'arrow') return; props.onExpiryChange(''); onNever('') }} />
}

function StepField({ flow, props, onContinue }: Readonly<{ flow: FlowState; props: ApiKeyCreateFlowProps; onContinue: () => void }>) {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  if (flow.step === 'name') {
    const nameError = flow.nameFocus > 0 ? getApiKeyNameError(flow.name) : null
    return <Input label={t('orbitMcp.keyName')} hideLabel name="api-key-name" placeholder={t('orbitMcp.keyNamePlaceholder')} autoComplete="off" required autoFocus value={flow.name} onChange={flow.setName} error={nameError ? t(nameError) : undefined} focusRequest={flow.nameFocus} disabled={props.busy} onSubmit={onContinue} />
  }
  if (flow.step === 'scope') {
    return <ApiKeyScopeList scopes={flow.scopes} onChange={flow.setScopes} disabled={props.busy} />
  }
  if (flow.step !== 'expiry') return null
  const expiryError = flow.expiryFocus > 0 && !validateApiKeyExpiry(props.expiresAt).valid
  return (
    <>
      <DateField label={t('profile.apiKeys.expiryDayLabel')} value={apiKeyExpiryDay(props.expiresAt, props.timeZone)} minDate={apiKeyExpiryFirstDay(props.timeZone)} focusRequest={flow.expiryFocus} disabled={props.busy} onChange={(day) => props.onExpiryChange(apiKeyExpiryFromDay(day, props.timeZone))} />
      {expiryError ? <ErrorText>{t('profile.apiKeys.expiryDayPassed')}</ErrorText> : null}
      {props.error ? <ErrorText>{props.error}</ErrorText> : null}
    </>
  )
}
