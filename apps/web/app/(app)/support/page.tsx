'use client'

import { unmappedBackendFormError } from '@orbit/shared/hooks'
import { extractBackendFieldErrors, getBackendFieldError } from '@orbit/shared/utils'

import { useState, useCallback, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useProfile } from '@/hooks/use-profile'
import { useOffline } from '@/hooks/use-offline'
import {
  buildSupportRequestBody,
  attachSupportVersion,
  getFriendlyErrorMessage,
  getSupportMessageFit,
  getSupportMessageMaxLength,
  getSupportSendReasonKey,
  normalizeSupportSubjectId,
  SUPPORT_SUBJECT_OPTIONS,
  type SupportSubjectId,
} from '@orbit/shared/utils'
import { sendSupportMessage } from '@/lib/actions/support'
import { accountIntentWithOrigin } from '@/lib/client-action'
import { getHeldAccountId } from '@/stores/auth-store'
import { getAccountGeneration } from '@/lib/session-epoch'
import {
  forgetStoredSupportDraft,
  readStoredSupportDraft,
  writeStoredSupportDraft,
} from '@/lib/support-draft-storage'
import { useIsClient } from '@/hooks/use-is-client'
import { useGoBackOrFallback } from '@/hooks/use-go-back-or-fallback'
import { useResetOnAccountChange } from '@/hooks/use-session-reset'
import { getAppVersion } from '@/lib/app-version'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { SupportGuided } from './_components/support-flow'

interface SupportDraft {
  subject: SupportSubjectId | null
  message: string
}

function readSupportDraft(): SupportDraft {
  const stored = readStoredSupportDraft()
  if (!stored) return { subject: null, message: '' }
  try {
    const draft = JSON.parse(stored) as Record<string, unknown>
    return {
      subject: normalizeSupportSubjectId(draft.subject),
      message: typeof draft.message === 'string' ? draft.message : '',
    }
  } catch {
    forgetStoredSupportDraft()
    return { subject: null, message: '' }
  }
}

/** The server never sees the stored draft, so the first paint is the empty form and the draft arrives with the browser. */
export default function SupportPage() {
  const isClient = useIsClient()
  return <SupportForm key={isClient ? 'browser' : 'server'} startsWithDraft={isClient} />
}

function SupportForm({ startsWithDraft }: Readonly<{ startsWithDraft: boolean }>) {
  const t = useTranslations()
  const goBackOrFallback = useGoBackOrFallback()
  const { profile, isError: profileFailed, refetch: refetchProfile } = useProfile()
  const { isOnline } = useOffline()

  const [initialDraft] = useState<SupportDraft>(() => startsWithDraft ? readSupportDraft() : { subject: null, message: '' })
  const draftRef = useRef(initialDraft)
  const [subject, setSubject] = useState(initialDraft.subject)
  const [message, setMessage] = useState(initialDraft.message)
  const [isSending, setIsSending] = useState(false)
  const [success, setSuccess] = useState(false)
  const [validationMessage, setValidationMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [subjectError, setSubjectError] = useState<string | null>(null)
  const [messageError, setMessageError] = useState<string | null>(null)
  const [subjectFocusRequest, setSubjectFocusRequest] = useState(0)
  const [messageFocusRequest, setMessageFocusRequest] = useState(0)

  useResetOnAccountChange(() => {
    draftRef.current = { subject: null, message: '' }
    setSubject(null)
    setMessage('')
    setSuccess(false)
    setError(null)
    setValidationMessage(null)
    setSubjectError(null)
    setMessageError(null)
  })

  const accountFailed = !profile && profileFailed
  const resolvedEmail = profile?.email || ''
  const hasSubject = subject !== null
  const hasMessage = Boolean(message.trim())
  const appVersion = getAppVersion()
  const messageFit = getSupportMessageFit(message, appVersion)
  const messageMaxLength = Math.max(getSupportMessageMaxLength(appVersion), message.length)
  const messageOverLimitHint = messageFit.fits
    ? null
    : t('profile.support.messageOverLimit', { overage: messageFit.overage })
  const disabledReasonKey = getSupportSendReasonKey({
    hasMessage,
    hasProfile: Boolean(profile),
    hasSubject,
    isOnline,
    isSending,
    messageFits: messageFit.fits,
  })
  const disabledReason = disabledReasonKey ? t(accountFailed ? 'profile.support.accountError' : disabledReasonKey) : null

  const persistDraft = useCallback((change: Partial<typeof initialDraft>) => {
    draftRef.current = { ...draftRef.current, ...change }
    writeStoredSupportDraft(JSON.stringify(draftRef.current))
  }, [])

  const validateFields = useCallback(() => {
    const nextSubjectError = subject ? null : t('profile.support.subjectRequired')
    const nextMessageError = !message.trim()
      ? t('profile.support.messageRequired')
      : messageOverLimitHint
    setSubjectError(nextSubjectError)
    setMessageError(nextMessageError)
    if (nextSubjectError) setSubjectFocusRequest((request) => request + 1)
    else if (nextMessageError) setMessageFocusRequest((request) => request + 1)
    return !nextSubjectError && !nextMessageError
  }, [message, messageOverLimitHint, subject, t])

  const handleSend = useCallback(async () => {
    if (isSending || !isOnline) return
    if (accountFailed) void refetchProfile()
    if (!validateFields() || !profile) return
    const selectedSubject = SUPPORT_SUBJECT_OPTIONS.find((option) => option.id === subject)
    if (!selectedSubject) return

    const intendedAccountId = getHeldAccountId()
    const accountGeneration = getAccountGeneration()
    setIsSending(true)
    setError(null)
    setValidationMessage(null)
    setSuccess(false)

    try {
      const payload = buildSupportRequestBody(profile, {
        subject: t(selectedSubject.labelKey),
        message: attachSupportVersion(message, appVersion),
      })
      await sendSupportMessage(payload, accountIntentWithOrigin(intendedAccountId))
      if (getHeldAccountId() !== intendedAccountId || getAccountGeneration() !== accountGeneration) {
        setError(t('errors.api.accountChanged'))
        return
      }
      setSuccess(true)
      captureGuidedFlowCompleted('support_request', 2, false)
      draftRef.current = { subject: null, message: '' }
      setSubject(null)
      setMessage('')
      forgetStoredSupportDraft()
    } catch (err: unknown) {
      const subjectFailure = getBackendFieldError(err, 'Subject')
      const messageFailure = getBackendFieldError(err, 'Message')
      if (extractBackendFieldErrors(err)) {
        const generalFailure = unmappedBackendFormError(err, ['Subject', 'Message'])
        setError(generalFailure ?? null)
        setValidationMessage(generalFailure ?? null)
        setSubjectError(subjectFailure ?? null)
        setMessageError(messageFailure ?? null)
        if (subjectFailure) setSubjectFocusRequest((request) => request + 1)
        else if (messageFailure) setMessageFocusRequest((request) => request + 1)
        return
      }
      setError(getFriendlyErrorMessage(err, t, 'profile.support.sendError', 'generic'))
    } finally {
      setIsSending(false)
    }
  }, [accountFailed, appVersion, isOnline, isSending, message, profile, refetchProfile, subject, t, validateFields])

  return (
    <div data-page-viewport="" className="flex min-h-0 w-full flex-1 flex-col">
      <SupportGuided
        sent={success}
        onDone={() => { setSuccess(false); goBackOrFallback('/profile') }}
        onDismissResult={() => setSuccess(false)}
        email={resolvedEmail}
        emailPending={!profile && !profileFailed}
        onEmailRetry={accountFailed ? () => void refetchProfile() : undefined}
        subject={subject}
        message={message}
        appVersion={appVersion}
        messageMaxLength={messageMaxLength}
        messageOverLimitHint={messageOverLimitHint}
        validationMessage={validationMessage}
        error={error}
        subjectError={subjectError}
        messageError={messageError}
        isSending={isSending}
        isOnline={isOnline}
        disabledReason={disabledReason}
        messageFocusRequest={messageFocusRequest}
        subjectFocusRequest={subjectFocusRequest}
        onSubjectSelect={(next, via) => {
          setSubject(next)
          setSubjectError(null)
          persistDraft({ subject: next })
          if (via !== 'arrow') setMessageFocusRequest((request) => request + 1)
        }}
        onMessageChange={(next) => {
          setMessage(next)
          setMessageError(null)
          persistDraft({ message: next })
        }}
        onMessageBlur={() => {
          if (!message.trim()) setMessageError(t('profile.support.messageRequired'))
        }}
        onSend={() => void handleSend()}
        onEdit={() => {
          setError(null)
          setValidationMessage(null)
          setMessageFocusRequest((request) => request + 1)
        }}
        onClose={() => goBackOrFallback('/profile')}
      />
    </div>
  )
}
