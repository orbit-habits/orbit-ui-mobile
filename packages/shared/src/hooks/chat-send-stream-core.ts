import type { QueryClient } from '@tanstack/query-core'
import { buildChatMessageWithFileContent } from '../chat'
import { ChatReplyLifecycle, nextQueuedChatPrompt, resolveChatRequestContext, sendQueuedChatPrompt } from '../chat/prompt-queue'
import { profileKeys } from '../query/keys'
import type { ChatStoreState } from '../stores/chat-store'
import type { Profile } from '../types/profile'
import type { ChatClientContext, ChatMessage, ChatResponse } from '../types/chat'
import { CHAT_STREAM_END_GRACE_MS, chatStreamIdleTimeoutMs } from '../chat/stream-constants'
import type { ChatStreamRequest, ChatStreamResult, PreparedChatTurn, ChatTurnReconciliation, ChatTurnOptions } from '../chat'
import { loadModule } from '../utils/load-module'
import { classifySendFailure, reconcileAgentQueries } from './chat-composer-core'
import type { createChatThreadScroll } from './chat-thread-scroll-core'
import { getFriendlyErrorMessage } from '../utils/error-utils'
import { hasComposerContent, type ComposerAttachment } from '../contracts/composer'
import type { StateHook } from './state-adapter'

export interface ComposerAttempt<Image, Payload> {
  turn?: PreparedChatTurn<Payload>
  intendedAccountId?: string | null
  content: string
  draftContent: string
  image: Image | null
  preview: string | null
  textFile: { name: string; content: string } | null
  restoreDraftOnFailure: boolean
  clearDraftOnSuccess: boolean
  restoredDraftRevision: number | null
  messageOrigin?: 'followUp'
  selectedOfferKey?: ChatClientContext['selectedOfferKey']
  previousStartingStep?: ChatClientContext['previousStartingStep']
  contextualRequest?: NonNullable<ChatStoreState['contextualSuggestion']>
}

export type ToolStep = { domain: string; access: string }
type Translate = (key: string, values?: Record<string, string | number | Date>) => string
type Current<Value> = { current: Value }
interface ComposerReplyContext extends Pick<ChatStoreState, 'setStreamingMessageId' | 'setIsTyping' | 'addMessage'> {
  t: Translate
  onModuleLoadError: (error: unknown) => void
  activeStepsRef: Current<ToolStep[]>
  setActiveSteps: (steps: ToolStep[]) => void
  stopReply: Current<(() => void) | null>
  scrollToBottom: (afterScroll?: () => void) => void
  getAccountGeneration: () => number
  getChat: () => ChatStoreState
  createMessageId: () => string
}
export interface ComposerSettlementContext extends Omit<ComposerReplyContext, 'stopReply' | 'getAccountGeneration' | 't'>, Pick<ChatStoreState, 'updateMessage'> {
  queryClient: QueryClient
  threadScroll: ReturnType<typeof createChatThreadScroll>
  setChat: (state: Partial<ChatStoreState>) => void
}
export interface ComposerStreamContext<Image, Payload> extends ComposerReplyContext, Pick<ChatStoreState, 'appendToMessageContent' | 'updateMessage'> {
  createTurnKey: () => string
  queryClient: QueryClient
  turnReconciliation: ChatTurnReconciliation
  buildChatFormData: (attempted: ChatStreamRequest<Image>) => Payload
  createTransport: (attempted: ChatStreamRequest<Image>, reply: { resetController: () => AbortController; armIdleTimer: () => void; ownsAccount: () => boolean }, onAccepted?: () => void) => ChatTurnOptions<Payload>['open']
  applyFinalResponse: (response: ChatResponse, draftMessageId: string | null, toolSteps: ToolStep[], firstReveal: Promise<void>, messageCost: 0 | 1, reply: ChatReplyLifecycle) => Promise<void>
  allowanceText: Translate
  isAbortError: (error: unknown) => boolean
}

export async function runComposerStream<Image, Payload>(context: ComposerStreamContext<Image, Payload>, attempted: ChatStreamRequest<Image> & { turn?: PreparedChatTurn<Payload> }, onAccepted?: () => void): Promise<ChatStreamResult> {
  const { t, activeStepsRef, setActiveSteps, stopReply, setIsTyping, scrollToBottom, turnReconciliation, queryClient, getAccountGeneration, getChat, createMessageId, setStreamingMessageId, addMessage } = context
  const startingAccountGeneration = getAccountGeneration()
  const ownsAccount = () => getAccountGeneration() === startingAccountGeneration
  let controller = new AbortController()
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const idleLimit = chatStreamIdleTimeoutMs(attempted)
  const armIdleTimer = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => controller.abort(), idleLimit)
  }
  let draftMessageId: string | null = null
  let firstReveal = Promise.resolve()
  const reply = new ChatReplyLifecycle({
    getChat, ownsAccount, getDraftMessageId: () => draftMessageId, createMessageId,
    stoppedMessage: t('shell.composer.queue.stopped'),
    clearActivity: () => { activeStepsRef.current = []; setActiveSteps([]) },
  })
  const { isHidden, stop } = reply
  stopReply.current = stop
  const ensureDraftMessage = () => {
    if (draftMessageId) return draftMessageId
    draftMessageId = createMessageId()
    setStreamingMessageId(draftMessageId)
    setIsTyping(false)
    addMessage({ id: draftMessageId, role: 'ai', content: '', timestamp: new Date(), answerToBlockId: attempted.blockAnswer?.blockId })
    firstReveal = new Promise<void>((resolve) => scrollToBottom(resolve))
    return draftMessageId
  }
  let finalReceived = false
  const terminal = { received: false }
  try {
    const { executeComposerStream } = await loadModule(() => import('./chat-stream-execution-core'), context.onModuleLoadError)
    if (isHidden()) return { kind: 'cancelled' }
    if (turnReconciliation.isPending) await turnReconciliation.reconcile(() => reconcileAgentQueries(queryClient))
    if (isHidden()) return { kind: 'cancelled' }
    attempted.turn ??= { key: context.createTurnKey(), payload: context.buildChatFormData(attempted) }
    const open = context.createTransport(attempted, {
      resetController: () => { controller.abort(); controller = new AbortController(); return controller }, armIdleTimer, ownsAccount,
    }, onAccepted)
    const outcome = await executeComposerStream(context, attempted, attempted.turn, {
      reply, ensureDraftMessage, getDraftMessageId: () => draftMessageId, getFirstReveal: () => firstReveal,
      ownsAccount, onTerminal: () => { terminal.received = true },
    }, open)
    finalReceived = outcome.kind === 'final'
    return outcome
  } catch (error: unknown) {
    return resolveComposerStreamFailure(context, reply, error, draftMessageId)
  } finally {
    clearTimeout(idleTimer)
    if (terminal.received) setTimeout(() => controller.abort(), CHAT_STREAM_END_GRACE_MS)
    else controller.abort()
    if (stopReply.current === stop) stopReply.current = null
    reply.finish(finalReceived)
  }
}

function resolveComposerStreamFailure(
  context: Pick<ComposerStreamContext<never, never>, 'isAbortError' | 'allowanceText'>,
  reply: ChatReplyLifecycle,
  error: unknown,
  draftMessageId: string | null,
): ChatStreamResult {
  if (reply.isHidden()) return { kind: 'cancelled' }
  return { kind: 'failed', failure: {
    status: context.isAbortError(error) ? 408 : null,
    error: getFriendlyErrorMessage(error, context.allowanceText, 'chat.sendError', 'generic'), code: null, cause: error,
  }, draftMessageId }
}

export async function settleComposerResponse(...args: Parameters<typeof import('./chat-stream-execution-core').settleComposerResponse>): Promise<void> {
  const { settleComposerResponse: settle } = await loadModule(() => import('./chat-stream-execution-core'), args[0].onModuleLoadError)
  return settle(...args)
}

interface ComposerFailureContext<Attempt extends ComposerAttempt<unknown, unknown>> extends Pick<ChatStoreState, 'updateMessage' | 'addMessage' | 'setIsTyping'> {
  restoreImage: (image: Attempt['image'], preview: string | null) => void
  restoreTextFile: (file: Attempt['textFile']) => void
  setDailyBudgetDate: (date: string) => void
  today: string
  setSendError: (error: string | null) => void
  setLastFailedSend: (attempt: Attempt | null) => void
  allowanceText: Translate
  scrollToBottom: () => void
  activeStepsRef: Current<ToolStep[]>
  setActiveSteps: (steps: ToolStep[]) => void
  setInput: ChatStoreState['setDraft']
  t: Translate
  getChat: () => ChatStoreState
  setChat: (state: (chat: ChatStoreState) => Partial<ChatStoreState>) => void
  createMessageId: () => string
  accountChangedCode?: string
}

export interface ComposerFailureHandlers<Attempt> {
  handleFailedSend: (failure: Extract<ChatStreamResult, { kind: 'failed' }>['failure'], attempted: Attempt, draftMessageId: string | null) => void
  handleAllowanceExceeded: (draftMessageId: string | null) => void
  handleDailyBudgetExceeded: (draftMessageId: string | null, attempted?: Attempt) => void
}

export function createComposerFailureHandlers<Attempt extends ComposerAttempt<unknown, unknown>>({ restoreImage, restoreTextFile, setDailyBudgetDate, today, setSendError, setLastFailedSend, allowanceText, updateMessage, addMessage, scrollToBottom, activeStepsRef, setActiveSteps, setIsTyping, setInput, t, getChat, setChat, createMessageId, accountChangedCode }: ComposerFailureContext<Attempt>): ComposerFailureHandlers<Attempt> {
  const handleDailyBudgetExceeded = (draftMessageId: string | null, attempted?: Attempt) => {
    if (attempted?.clearDraftOnSuccess && attempted.restoredDraftRevision === getChat().draftRevision) {
      restoreImage(attempted.image, attempted.preview)
      restoreTextFile(attempted.textFile)
    }
    setDailyBudgetDate(today)
    setSendError(null)
    setLastFailedSend(null)
    if (draftMessageId) setChat(state => ({ messages: state.messages.filter(message => message.id !== draftMessageId) }))
  }

  const handleAllowanceExceeded = (draftMessageId: string | null) => {
    setSendError(null)
    setLastFailedSend(null)
    const limitReason = allowanceText('chat.limitReachedError')
    if (draftMessageId) {
      updateMessage(draftMessageId, { content: limitReason, parts: undefined })
    } else {
      addMessage({
        id: createMessageId(),
        role: 'ai',
        content: limitReason,
        timestamp: new Date(),
      })
    }
    scrollToBottom()
  }

  const handleFailedSend = (
    failureInput: Extract<ChatStreamResult, { kind: 'failed' }>['failure'],
    attempted: Attempt,
    draftMessageId: string | null,
  ) => {
    activeStepsRef.current = []
    setActiveSteps([])
    setIsTyping(false)
    let failedAttempt = attempted
    if (attempted.restoreDraftOnFailure && !getChat().draft) {
      setInput(attempted.draftContent)
      failedAttempt = {
        ...attempted,
        restoreDraftOnFailure: false,
        restoredDraftRevision: getChat().draftRevision,
      }
    }
    if (accountChangedCode && failureInput.code === accountChangedCode) {
      const message = t('errors.api.accountChanged')
      setSendError(message)
      setLastFailedSend(null)
      if (draftMessageId) updateMessage(draftMessageId, { content: message, parts: undefined })
      else addMessage({ id: createMessageId(), role: 'ai', content: message, timestamp: new Date() })
      scrollToBottom()
      return
    }
    const resolvedError = failureInput.error.trim() || t('chat.sendError')
    const failure = classifySendFailure({
      status: failureInput.status,
      code: failureInput.code,
      reason: resolvedError,
    })

    if (failure.kind === 'dailyBudget') {
      handleDailyBudgetExceeded(draftMessageId, failedAttempt)
      return
    }

    if (failure.kind === 'limit') {
      handleAllowanceExceeded(draftMessageId)
      return
    }

    setSendError(t(failure.kind === 'timeout' ? 'chat.timeoutError' : 'chat.sendError'))
    setLastFailedSend(failedAttempt)
    if (draftMessageId) setChat(state => ({ messages: state.messages.flatMap(message => {
      if (message.id !== draftMessageId) return [message]
      return message.plan ? [{ ...message, content: '', parts: undefined }] : []
    }) }))
  }
  return { handleFailedSend, handleAllowanceExceeded, handleDailyBudgetExceeded }
}

export interface ComposerRetryDraft {
  draft: string
  draftRevision: number
  attachments: readonly ComposerAttachment[]
}

function attachmentIdentity(composer: ComposerRetryDraft): string {
  return composer.attachments.map(attachment => `${attachment.id}:${attachment.name}`).join('\n')
}

export function canRetryComposerSend(attempted: object | null, atFailure: ComposerRetryDraft, current: ComposerRetryDraft & { isSending: boolean }): boolean {
  if (!attempted || current.isSending) return false
  if (!hasComposerContent(current.draft, current.attachments)) return true
  return current.draftRevision === atFailure.draftRevision && attachmentIdentity(current) === attachmentIdentity(atFailure)
}

export async function retryComposerSend<Attempt extends Pick<ComposerAttempt<unknown, unknown>, 'clearDraftOnSuccess' | 'restoredDraftRevision'>>(attempted: Attempt | null, performSend: (attempt: Attempt, isRetry: boolean) => Promise<boolean>, getChat: () => ChatStoreState, getAccountGeneration: () => number, clearDraft: () => void): Promise<void> {
  const sendState = getChat()
  if (!attempted || sendState.isTyping || sendState.streamingMessageId !== null) return
  const startingAccountGeneration = getAccountGeneration()
  const succeeded = await performSend(attempted, true)
  if (getAccountGeneration() === startingAccountGeneration && succeeded && attempted.clearDraftOnSuccess &&
    attempted.restoredDraftRevision !== null && getChat().draftRevision === attempted.restoredDraftRevision) clearDraft()
}

export function createUsePrepareChatSend({
  useRef,
  useState,
  useCallback,
  prepareSendForGeneration,
}: {
  useRef: <Value>(initial: Value) => { current: Value }
  useState: StateHook
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  prepareSendForGeneration: (generation: number, reportHistoryFailure: (generation: number) => void) => boolean | Promise<boolean>
}) {
  return function usePrepareSend(reportHistoryFailure: (generation: number) => void) {
    const preparing = useRef(false)
    const [isPreparing, setIsPreparing] = useState(false)
    const prepareSend = useCallback((generation: number): boolean | Promise<boolean> => {
      if (preparing.current) return false
      const ready = prepareSendForGeneration(generation, reportHistoryFailure)
      if (typeof ready === 'boolean') return ready
      preparing.current = true
      setIsPreparing(true)
      return ready.finally(() => {
        preparing.current = false
        setIsPreparing(false)
      })
    }, [reportHistoryFailure])
    return { prepareSend, isPreparing }
  }
}

export function prepareComposerMessageSend<Image>(params: {
  content: string | undefined
  requestContext: 'followUp' | Pick<ChatClientContext, 'previousStartingStep' | 'selectedOfferKey'> | undefined
  contextualRequest: NonNullable<ChatStoreState['contextualSuggestion']> | undefined
  draft: string
  selectedTextFile: { name: string; content: string } | null
  selectedImage: Image | null
  imagePreview: string | null
  attachments: readonly ComposerAttachment[]
  isOnline: boolean
  dailyBudgetReached: boolean
  atMessageLimit: boolean
  t: Translate
  allowanceText: Translate
  setSendError: (error: string | null) => void
  addMessage: (message: ChatMessage) => void
  scrollToBottom: () => void
  createMessageId: () => string
}) {
  const { messageOrigin, previousStartingStep, selectedOfferKey, sendsComposerDraft } = resolveChatRequestContext(
    params.content,
    params.requestContext,
  )
  const typedContent = params.content?.trim() ?? params.draft.trim()
  const messageContent = params.selectedTextFile && sendsComposerDraft
    ? buildChatMessageWithFileContent({
      message: typedContent,
      fileLabel: params.t('chat.fileAttached', { name: params.selectedTextFile.name }),
      fileContent: params.selectedTextFile.content,
    })
    : typedContent
  if (!hasComposerContent(typedContent, sendsComposerDraft ? params.attachments : [])) return null
  if (!params.isOnline) {
    params.setSendError(params.t('shell.composer.offline.reason'))
    return null
  }
  if (params.dailyBudgetReached) return null
  if (params.atMessageLimit) {
    params.setSendError(null)
    params.addMessage({
      id: params.createMessageId(),
      role: 'ai',
      content: params.allowanceText('chat.limitReachedError'),
      timestamp: new Date(),
    })
    params.scrollToBottom()
    return null
  }
  function buildAttempt(
    consumesComposerDraft: boolean,
    intendedAccountId: string | null,
  ): ComposerAttempt<Image, FormData> & { intendedAccountId: string | null }
  function buildAttempt(consumesComposerDraft: boolean): ComposerAttempt<Image, FormData>
  function buildAttempt(
    consumesComposerDraft: boolean,
    intendedAccountId?: string | null,
  ): ComposerAttempt<Image, FormData> {
    return {
      ...(intendedAccountId !== undefined ? { intendedAccountId } : {}),
      content: messageContent,
      draftContent: sendsComposerDraft ? params.draft : typedContent,
      image: sendsComposerDraft ? params.selectedImage : null,
      preview: sendsComposerDraft ? params.imagePreview : null,
      textFile: sendsComposerDraft ? params.selectedTextFile : null,
      restoreDraftOnFailure: consumesComposerDraft,
      clearDraftOnSuccess: consumesComposerDraft,
      restoredDraftRevision: null,
      messageOrigin,
      previousStartingStep,
      selectedOfferKey,
      contextualRequest: params.contextualRequest,
    }
  }
  return {
    sendsComposerDraft,
    buildAttempt,
  }
}

export function createUseChatQueueAndRetryState({
  useCallback,
  useEffect,
  useState,
  getChat,
}: {
  useCallback: <Fn extends (...args: never[]) => unknown>(fn: Fn, dependencies: readonly unknown[]) => Fn
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useState: StateHook
  getChat: () => ChatStoreState
}) {
  return function useChatQueueAndRetryState<Attempt extends object>(params: {
    isOnline: boolean
    atMessageLimit: boolean
    queryClient: QueryClient
    isSending: boolean
    queuePaused: boolean
    queueReady: boolean
    queuedPrompts: readonly unknown[]
    lastFailedSend: Attempt | null
    retryComposer: ComposerRetryDraft
  }) {
    const { isOnline, atMessageLimit, queryClient, isSending, queuePaused, queueReady, queuedPrompts, lastFailedSend, retryComposer } = params
    const sendQueuedPrompt = useCallback((id: string) => sendQueuedChatPrompt(
      getChat(), id, isOnline && !atMessageLimit, queryClient.getQueryData<Profile>(profileKeys.detail()),
    ), [atMessageLimit, isOnline, queryClient])

    useEffect(() => {
      const nextId = nextQueuedChatPrompt(getChat())
      if (nextId) void sendQueuedPrompt(nextId)
    }, [isSending, queuePaused, queueReady, queuedPrompts, sendQueuedPrompt])

    const [failure, setFailure] = useState({ attempt: lastFailedSend, composer: retryComposer })
    if (failure.attempt !== lastFailedSend) setFailure({ attempt: lastFailedSend, composer: retryComposer })
    const canRetryLastSend = canRetryComposerSend(lastFailedSend, failure.attempt === lastFailedSend ? failure.composer : retryComposer, { ...retryComposer, isSending })
    return { sendQueuedPrompt, canRetryLastSend }
  }
}
