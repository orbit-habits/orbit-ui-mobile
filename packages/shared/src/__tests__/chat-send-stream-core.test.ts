import { createServer,type IncomingMessage,type Server,type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { QueryClient } from '@tanstack/query-core'
import { afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi } from 'vitest'
import { readBodyChunks } from '../utils/body-reader'
import { ChatTurnReconciliation } from '../chat/stream-turn'
import { createChatStoreState,type ChatStoreState } from '../stores/chat-store'
import { chatResponseSchema } from '../types/chat'
import { habitKeys, profileKeys } from '../query/keys'
import { BlockAnswerSubmission } from '../chat/block-answer-submission'
import { choiceBlockFixture } from '../test-support/choice-fixtures'
import {
canRetryComposerSend,createComposerFailureHandlers,retryComposerSend,runComposerStream,settleComposerResponse,
type ComposerAttempt,
} from '../hooks/chat-send-stream-core'
import { CHAT_BLOCK_ANSWER_IDLE_TIMEOUT_MS, CHAT_STREAM_END_GRACE_MS } from '../chat/stream-constants'
import '../hooks/chat-stream-execution-core'
import { createChatThreadScroll } from '../hooks/chat-thread-scroll-core'
import { createMockProfile } from './factories'
import { makeAstraPlan } from '../test-support/astra-plan-fixtures'

function composerHarness() {
  let chat: ChatStoreState
  const setChat = (update: Partial<ChatStoreState> | ((current: ChatStoreState) => Partial<ChatStoreState>)) => {
    chat = { ...chat, ...(typeof update === 'function' ? update(chat) : update) }
  }
  chat = createChatStoreState(setChat)
  chat.beginReply()
  let generation = 0
  let nextId = 0
  const queryClient = new QueryClient()
  queryClient.setQueryData(profileKeys.detail(), createMockProfile({ aiMessagesUsed: 0 }))
  const context = {
    ...chat, onModuleLoadError: vi.fn(), getChat: () => chat, setChat, queryClient,
    t: (key: string) => key, allowanceText: (key: string) => key,
    activeStepsRef: { current: [] as { domain: string; access: string }[] }, setActiveSteps: vi.fn(),
    stopReply: { current: null as (() => void) | null }, scrollToBottom: (revealed?: () => void) => revealed?.(),
    getAccountGeneration: () => generation, createTurnKey: () => '11111111-1111-4111-8111-111111111111', createMessageId: () => `message-${++nextId}`,
    threadScroll: createChatThreadScroll(), turnReconciliation: new ChatTurnReconciliation(),
    buildChatFormData: (attempt: { content: string }) => attempt.content,
    isAbortError: (error: unknown) => error instanceof Error && error.name === 'AbortError',
    applyFinalResponse: (...args: Parameters<typeof settleComposerResponse> extends [unknown, ...infer Args] ? Args : never) => settleComposerResponse(context, ...args),
  }
  return { context, replaceAccount: () => { generation += 1; chat = createChatStoreState(setChat) } }
}

function attemptedSend(): ComposerAttempt<string, string> {
  return { content: 'Read', draftContent: 'Read', image: 'image', preview: 'preview', textFile: null,
    restoreDraftOnFailure: true, clearDraftOnSuccess: true, restoredDraftRevision: null }
}

afterEach(() => vi.useRealTimers())

describe('shared composer stream', () => {
  it('renders a plan before text and applies only matching live step updates', async () => {
    const { context } = composerHarness()
    const plan = makeAstraPlan()
    const step = { ...plan.steps[0]!, status: 'done' }
    const observations: ChatStoreState['messages'][] = []
    const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`
    const result = await runComposerStream({ ...context, createTransport: () => async () => ({ kind: 'stream', chunks: (async function* () {
      yield frame({ type: 'plan_step', planId: plan.id, planStep: step })
      observations.push(context.getChat().messages)
      yield frame({ type: 'plan', plan })
      observations.push(context.getChat().messages)
      yield frame({ type: 'plan_step', planId: 'another-plan', planStep: step })
      observations.push(context.getChat().messages)
      yield frame({ type: 'plan_step', planId: plan.id, planStep: step })
      observations.push(context.getChat().messages)
      yield frame({ type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Saved', actions: [], plan: { ...plan, steps: [step, ...plan.steps.slice(1)] } }) })
    })() }) }, { ...attemptedSend(), messageCost: 0 })
    expect(observations[0]).toEqual([])
    expect(observations[1]?.[0]?.plan).toEqual(plan)
    expect(observations[2]?.[0]?.plan).toEqual(plan)
    expect(observations[3]?.[0]?.id).toBe(observations[1]?.[0]?.id)
    expect(observations[3]?.[0]?.plan?.steps[0]).toEqual(step)
    expect(result).toEqual({ kind: 'final' })
    expect(context.getChat().messages).toHaveLength(1)
    expect(context.getChat().messages[0]?.plan?.steps[0]).toEqual(step)
    context.queryClient.clear()
  })

  it('reuses the prepared turn across transport retries and settles its final response once', async () => {
    const { context } = composerHarness()
    const response = chatResponseSchema.parse({ aiMessage: 'Saved', actions: [] })
    const open = vi.fn()
      .mockResolvedValueOnce({ kind: 'httpError', status: 500, error: 'Unavailable', code: null })
      .mockResolvedValueOnce({ kind: 'stream', chunks: (async function* () {
        yield 'data: {"type":"delta","text":"Saving"}\n\n'
        yield `data: ${JSON.stringify({ type: 'final', response })}\n\n`
      })() })
    const request = { ...attemptedSend(), messageCost: 1 as const }
    const result = await runComposerStream({ ...context, createTransport: () => open }, request)
    expect(result).toEqual({ kind: 'final' })
    expect(open).toHaveBeenCalledTimes(2)
    expect(open.mock.calls[0]?.[0]).toBe(open.mock.calls[1]?.[0])
    expect(open.mock.calls[0]?.[0].key).toBe(context.createTurnKey())
    expect(context.getChat().messages[0]?.id).toMatch(/^message-/)
    expect(context.getChat().messages.map(message => message.content)).toEqual(['Saved'])
    expect(context.getChat().replyActive).toBe(false)
    expect(context.queryClient.getQueryData<ReturnType<typeof createMockProfile>>(profileKeys.detail())?.aiMessagesUsed).toBe(1)
    expect(context.stopReply.current).toBeNull()
    context.queryClient.clear()
  })

  function sendSilentCardAnswer(context: ReturnType<typeof composerHarness>['context'], silenceMs: number) {
    const finishedAt = Date.now() + silenceMs
    const final = `data: ${JSON.stringify({ type: 'final', response: { aiMessage: 'Simplified', actions: [] } })}\n\n`
    return runComposerStream({ ...context, createTransport: (_request, { resetController, armIdleTimer }) => async () => {
      const { signal } = resetController()
      armIdleTimer()
      return { kind: 'stream', chunks: (async function* () {
        yield 'data: {"type":"started"}\n\n'
        await new Promise<void>((resolve, reject) => {
          setTimeout(resolve, finishedAt - Date.now())
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
        })
        yield final
      })() }
    } }, { ...attemptedSend(), messageCost: 1, blockAnswer: { blockId: '22222222-2222-4222-8222-222222222222', selectedIds: [], freeText: 'Too much' } })
  }

  it('waits out a card answer that the server computes in silence past the chat idle timeout', async () => {
    vi.useFakeTimers()
    const { context } = composerHarness()
    const pending = sendSilentCardAnswer(context, 150_000)
    await vi.advanceTimersByTimeAsync(150_000)
    expect(await pending).toEqual({ kind: 'final' })
    expect(context.getChat().messages.map(message => message.content)).toEqual(['Simplified'])
    context.queryClient.clear()
  })

  it('aborts a card answer that stays silent past the card limit on both sends', async () => {
    vi.useFakeTimers()
    const { context } = composerHarness()
    const pending = sendSilentCardAnswer(context, CHAT_BLOCK_ANSWER_IDLE_TIMEOUT_MS * 3)
    await vi.advanceTimersByTimeAsync(CHAT_BLOCK_ANSWER_IDLE_TIMEOUT_MS * 2)
    expect(await pending).toMatchObject({ kind: 'failed', failure: { status: 408 } })
    context.queryClient.clear()
  })

  it('discards a late final response after account replacement', async () => {
    const { context, replaceAccount } = composerHarness()
    const result = await runComposerStream({ ...context, createTransport: () => async () => ({ kind: 'stream', chunks: (async function* () {
      yield 'data: {"type":"delta","text":"Previous account"}\n\n'
      replaceAccount()
      yield `data: ${JSON.stringify({ type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Late', actions: [] }) })}\n\n`
    })() }) }, { ...attemptedSend(), messageCost: 1 })
    expect(result).toEqual({ kind: 'cancelled' })
    expect(context.getChat().messages).toEqual([])
    expect(context.queryClient.getQueryData<ReturnType<typeof createMockProfile>>(profileKeys.detail())?.aiMessagesUsed).toBe(0)
    expect(context.stopReply.current).toBeNull()
    context.queryClient.clear()
  })

  it('retains a retryable turn when the transport fails before a terminal response', async () => {
    const { context } = composerHarness()
    const request = { ...attemptedSend(), messageCost: 1 as const }
    const thrown = new Error('Unavailable')
    const result = await runComposerStream({ ...context, createTransport: () => async () => { throw thrown } }, request)
    expect(result).toMatchObject({ kind: 'failed', failure: { status: null } })
    expect(result.kind === 'failed' && result.failure.cause).toBe(thrown)
    expect(request.turn?.payload).toBe('Read')
    expect(context.getChat().replyActive).toBe(false)
    expect(context.getChat().messages).toEqual([])
    context.queryClient.clear()
  })

  it('names the unreadable field as the cause when no send returns a terminal event', async () => {
    const { context } = composerHarness()
    const result = await runComposerStream({ ...context, createTransport: () => async () => ({ kind: 'stream', chunks: (async function* () {
      yield 'data: {"type":"final","response":{"actions":null}}\n\n'
    })() }) }, { ...attemptedSend(), messageCost: 1 })
    expect(result).toMatchObject({ kind: 'failed', failure: { status: null, cause: 'response.actions: invalid_type' } })
    context.queryClient.clear()
  })
})

describe('shared composer stop', () => {
  const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`
  function gate() {
    let release!: () => void
    const promise = new Promise<void>(resolve => { release = resolve })
    return { promise, release }
  }
  function untilAbort(signal: AbortSignal, work: Promise<void>): Promise<void> {
    return Promise.race([work, new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })])
  }

  it.each([
    { phase: 'open', ending: 'final', text: 'shell.composer.queue.stopped', used: 1 },
    { phase: 'stream', ending: 'final', text: 'Partial', used: 1 },
    { phase: 'stream', ending: 'disconnect', text: 'Partial', used: 0 },
  ] as const)('sends one request when stopped during $phase and the stream ends with $ending', async ({ phase, ending, text, used }) => {
    const { context } = composerHarness()
    const reachedStop = gate()
    const stopped = gate()
    const open = vi.fn()
    const createTransport: Parameters<typeof runComposerStream<string, string>>[0]['createTransport'] = (_attempted, reply) => async (turn) => {
      open(turn)
      const { signal } = reply.resetController()
      if (phase === 'open') { reachedStop.release(); await untilAbort(signal, stopped.promise) }
      return { kind: 'stream', chunks: (async function* () {
        if (phase === 'stream') {
          yield frame({ type: 'delta', text: 'Partial' })
          reachedStop.release()
          await untilAbort(signal, stopped.promise)
        }
        if (ending === 'disconnect') throw new TypeError('Disconnected')
        yield frame({ type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Hidden final', actions: [] }) })
      })() }
    }
    const request = { ...attemptedSend(), messageCost: 1 as const }
    const running = runComposerStream({ ...context, createTransport }, request)
    await reachedStop.promise
    context.stopReply.current?.()
    stopped.release()
    expect(await running).toEqual({ kind: 'cancelled' })
    expect(open).toHaveBeenCalledOnce()
    expect(request.turn?.key).toBe(ending === 'disconnect' ? context.createTurnKey() : undefined)
    expect(context.getChat().messages.map(message => message.content)).toEqual([text])
    expect(context.queryClient.getQueryData<ReturnType<typeof createMockProfile>>(profileKeys.detail())?.aiMessagesUsed).toBe(used)
    expect(context.getChat().replyActive).toBe(false)
    expect(context.stopReply.current).toBeNull()
    context.queryClient.clear()
  })

  it('resends once after a 503 when nothing stopped the reply', async () => {
    const { context } = composerHarness()
    const open = vi.fn()
      .mockResolvedValueOnce({ kind: 'httpError', status: 503, error: 'Unavailable', code: null })
      .mockResolvedValueOnce({ kind: 'stream', chunks: (async function* () {
        yield frame({ type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Recovered', actions: [] }) })
      })() })
    expect(await runComposerStream({ ...context, createTransport: () => open }, { ...attemptedSend(), messageCost: 1 })).toEqual({ kind: 'final' })
    expect(open).toHaveBeenCalledTimes(2)
    expect(context.getChat().messages.map(message => message.content)).toEqual(['Recovered'])
    context.queryClient.clear()
  })
})

describe('shared composer recovery', () => {
  it('restores a failed draft once and respects a newer draft when the daily ceiling is reached', () => {
    const { context } = composerHarness()
    const restoreImage = vi.fn()
    const setLastFailedSend = vi.fn()
    const setDailyBudgetDate = vi.fn()
    const handlers = createComposerFailureHandlers({ ...context, restoreImage, restoreTextFile: vi.fn(),
      setDailyBudgetDate, today: '2026-09-16', setSendError: vi.fn(), setLastFailedSend, setInput: context.getChat().setDraft })
    handlers.handleFailedSend({ status: 408, code: null, error: 'Timeout' }, attemptedSend(), null)
    expect(context.getChat().draft).toBe('Read')
    const failed = setLastFailedSend.mock.lastCall?.[0] as ComposerAttempt<string, string>
    expect(failed.restoreDraftOnFailure).toBe(false)
    expect(failed.restoredDraftRevision).toBe(context.getChat().draftRevision)
    context.getChat().setDraft('New draft')
    handlers.handleDailyBudgetExceeded(null, failed)
    expect(restoreImage).not.toHaveBeenCalled()
    expect(context.getChat().draft).toBe('New draft')
    expect(setDailyBudgetDate).toHaveBeenCalledWith('2026-09-16')
    context.queryClient.clear()
  })

  it.each([
    { failure: 'generic', status: 503, reason: 'chat.sendError', draft: false },
    { failure: 'generic', status: 503, reason: 'chat.sendError', draft: true },
    { failure: 'timeout', status: 408, reason: 'chat.timeoutError', draft: false },
    { failure: 'timeout', status: 408, reason: 'chat.timeoutError', draft: true },
  ])('reports a $failure failure once in the composer with retry (draft reply: $draft)', ({ status, reason, draft }) => {
    const { context } = composerHarness()
    const setSendError = vi.fn()
    const setLastFailedSend = vi.fn()
    const restoreImage = vi.fn()
    const handlers = createComposerFailureHandlers({ ...context, restoreImage, restoreTextFile: vi.fn(),
      setDailyBudgetDate: vi.fn(), today: '2026-09-16', setSendError, setLastFailedSend, setInput: context.getChat().setDraft })
    context.getChat().addMessage({ id: 'question', role: 'user', content: 'Read', timestamp: new Date() })
    if (draft) context.getChat().addMessage({ id: 'draft-reply', role: 'ai', content: 'Partial', timestamp: new Date() })
    handlers.handleFailedSend({ status, code: null, error: 'Unavailable' }, attemptedSend(), draft ? 'draft-reply' : null)
    expect(setSendError.mock.calls).toEqual([[reason]])
    expect(context.getChat().messages.map(message => message.id)).toEqual(['question'])
    expect(context.getChat().messages.some(message => message.content === 'chat.aiError')).toBe(false)
    expect(context.getChat().draft).toBe('Read')
    expect(setLastFailedSend).toHaveBeenCalledWith(expect.objectContaining({ content: 'Read', image: 'image', preview: 'preview', restoreDraftOnFailure: false }))
    context.queryClient.clear()
  })

  it('keeps a failed reply plan and drops its partial text without a second error', () => {
    const { context } = composerHarness()
    const setSendError = vi.fn()
    const handlers = createComposerFailureHandlers({ ...context, restoreImage: vi.fn(), restoreTextFile: vi.fn(),
      setDailyBudgetDate: vi.fn(), today: '2026-09-16', setSendError, setLastFailedSend: vi.fn(), setInput: context.getChat().setDraft })
    const plan = makeAstraPlan()
    context.getChat().addMessage({ id: 'draft-reply', role: 'ai', content: 'Partial', plan, timestamp: new Date() })
    handlers.handleFailedSend({ status: 503, code: null, error: 'Unavailable' }, attemptedSend(), 'draft-reply')
    expect(setSendError.mock.calls).toEqual([['chat.sendError']])
    expect(context.getChat().messages).toEqual([expect.objectContaining({ id: 'draft-reply', content: '', plan })])
    context.queryClient.clear()
  })

  it.each(['new draft', 'new account', 'matching revision'] as const)('clears only the matching retry draft: %s', async scenario => {
    const { context, replaceAccount } = composerHarness()
    context.getChat().setDraft('Read')
    const attempt = { ...attemptedSend(), restoredDraftRevision: context.getChat().draftRevision }
    const clearDraft = vi.fn(() => context.getChat().setDraft(''))
    await retryComposerSend(attempt, async () => {
      if (scenario === 'new account') replaceAccount()
      if (scenario === 'new draft') context.getChat().setDraft('New draft')
      return true
    }, context.getChat, context.getAccountGeneration, clearDraft)
    expect(clearDraft).toHaveBeenCalledTimes(scenario === 'matching revision' ? 1 : 0)
    context.queryClient.clear()
  })
})

describe('shared composer request after the stream', () => {
  const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`

  async function signalAfterSend(chunks: string[]) {
    vi.useFakeTimers()
    const { context } = composerHarness()
    let signal: AbortSignal | undefined
    await runComposerStream({ ...context, createTransport: (_request, { resetController }) => async () => {
      signal = resetController().signal
      return { kind: 'stream' as const, chunks: (async function* () { yield* chunks })() }
    } }, { ...attemptedSend(), messageCost: 0 })
    context.queryClient.clear()
    return signal!
  }

  it.each([
    ['final', { type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Saved', actions: [] }) }],
    ['error', { type: 'error', status: 500, error: 'Boom' }],
  ])('aborts only after the end grace when %s ended the stream', async (_name, event) => {
    const signal = await signalAfterSend([frame(event)])
    await vi.advanceTimersByTimeAsync(CHAT_STREAM_END_GRACE_MS - 1)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(signal.aborted).toBe(true)
  })

  it('aborts at once when the stream ended with no terminal event', async () => {
    const signal = await signalAfterSend([])
    expect(signal.aborted).toBe(true)
  })
})

describe('canRetryComposerSend', () => {
  const attempted = { content: 'Quais habitos tenho hoje' }
  const image = [{ id: 'chat-image', kind: 'image' as const, name: 'walk.png' }]
  const restored = { draft: 'Quais habitos tenho hoje', draftRevision: 4, attachments: [] }
  it.each([
    ['no failed send', null, restored, { ...restored, isSending: false }, false],
    ['a running reply', attempted, restored, { ...restored, isSending: true }, false],
    ['the unchanged restored draft', attempted, restored, { ...restored, isSending: false }, true],
    ['an edited restored draft', attempted, restored, { ...restored, draft: 'Quais habitos tenho amanha', draftRevision: 5, isSending: false }, false],
    ['an attachment added to the restored draft', attempted, restored, { ...restored, attachments: image, isSending: false }, false],
    ['an emptied composer', attempted, restored, { draft: '  ', draftRevision: 6, attachments: [], isSending: false }, true],
    ['an unsent note the failed send left alone', attempted, { draft: 'Unsent note', draftRevision: 2, attachments: image }, { draft: 'Unsent note', draftRevision: 2, attachments: image, isSending: false }, true],
    ['a replaced attachment', attempted, { draft: 'Olha isto', draftRevision: 2, attachments: image }, { draft: 'Olha isto', draftRevision: 2, attachments: [{ ...image[0]!, name: 'run.png' }], isSending: false }, false],
    ['an image without text', attempted, restored, { draft: '', draftRevision: 7, attachments: image, isSending: false }, true],
  ])('decides retry for %s', (_case, failed, atFailure, current, expected) => {
    expect(canRetryComposerSend(failed, atFailure, current)).toBe(expected)
  })
})

describe('shared composer stream over a real fetch', () => {
  const frame = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`
  const finalFrame = frame({ type: 'final', response: chatResponseSchema.parse({ aiMessage: 'Saved', actions: [] }) })
  type Route = (request: IncomingMessage, response: ServerResponse, hits: number) => void
  let server: Server
  let route: Route
  let hits = 0
  let readSecondBranch: ((response: Response) => void) | undefined
  const unhandled: unknown[] = []
  const onUnhandled = (reason: unknown) => { unhandled.push(reason) }

  beforeAll(async () => {
    server = createServer((request, response) => { hits += 1; route(request, response, hits) })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  })
  afterAll(async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  })
  beforeEach(() => { readSecondBranch = undefined; hits = 0; unhandled.length = 0; process.on('unhandledRejection', onUnhandled) })
  afterEach(() => { process.off('unhandledRejection', onUnhandled) })

  const sse = (response: ServerResponse, ...frames: string[]) => {
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const text of frames) response.write(text)
  }
  async function* textChunks(body: ReadableStream<Uint8Array> | null, onActivity: () => void) {
    const decoder = new TextDecoder()
    for await (const chunk of readBodyChunks(body)) { onActivity(); yield decoder.decode(chunk, { stream: true }) }
  }
  const transport = ({ resetController, armIdleTimer, ownsAccount }: { resetController: () => AbortController; armIdleTimer: () => void; ownsAccount: () => boolean }) =>
    async (turn: { key: string }) => {
      const controller = resetController()
      armIdleTimer()
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { method: 'POST', headers: { 'Idempotency-Key': turn.key }, signal: controller.signal })
      if (!response.ok) return { kind: 'httpError' as const, status: response.status, error: 'Unavailable', code: null }
      void ownsAccount
      readSecondBranch?.(response)
      return { kind: 'stream' as const, chunks: textChunks(response.body, armIdleTimer) }
    }
  const settle = async () => { for (let turn = 0; turn < 5; turn += 1) await new Promise(resolve => setTimeout(resolve, 20)) }

  async function send(setup?: (harness: ReturnType<typeof composerHarness>) => void) {
    const harness = composerHarness()
    setup?.(harness)
    const result = await runComposerStream({ ...harness.context, createTransport: (_request, reply) => transport(reply) }, { ...attemptedSend(), messageCost: 1 })
    await settle()
    harness.context.queryClient.clear()
    return { result, ...harness }
  }

  it.each([
    ['a final event with the body left open', (_request: IncomingMessage, response: ServerResponse) => sse(response, frame({ type: 'delta', text: 'Hi' }), finalFrame), { kind: 'final' }],
    ['an error event with the body left open', (_request: IncomingMessage, response: ServerResponse) => sse(response, frame({ type: 'error', status: 500, error: 'Boom' })), { kind: 'failed' }],
    ['a body that ends without a terminal event', (_request: IncomingMessage, response: ServerResponse) => { sse(response, frame({ type: 'delta', text: 'Hi' })); response.end() }, { kind: 'failed' }],
    ['a 503 that the second attempt answers', (_request: IncomingMessage, response: ServerResponse, count: number) => {
      if (count === 1) { response.writeHead(503, { 'content-type': 'application/json' }); response.end('{"error":"down"}'); return }
      sse(response, finalFrame)
    }, { kind: 'final' }],
  ])('raises no unhandled rejection for %s', async (_name, handler, expected) => {
    route = handler
    const { result } = await send()
    expect(result).toMatchObject(expected)
    expect(unhandled).toEqual([])
  })

  it.each([
    ['final', finalFrame],
    ['error', frame({ type: 'error', status: 500, error: 'Boom' })],
  ])('lets a second reader of the body reach the end that follows %s', async (_name, terminal) => {
    route = (_request, response) => { sse(response, terminal); setTimeout(() => response.end(), 50) }
    let secondRead: Promise<string> | undefined
    readSecondBranch = response => { secondRead = response.clone().text(); void secondRead.then(() => {}) }
    await send()
    await expect(secondRead).resolves.toBe(terminal)
    expect(unhandled).toEqual([])
  })

  it('leaves a cloned body that stays open after final to the end grace', async () => {
    route = (_request, response) => sse(response, finalFrame)
    let settled = false
    readSecondBranch = response => { void response.clone().text().then(() => { settled = true }, () => { settled = true }) }
    const { result } = await send()
    expect(result).toEqual({ kind: 'final' })
    expect(settled).toBe(false)
    expect(unhandled).toEqual([])
  })

  it('raises no unhandled rejection when a stop lands mid-stream', async () => {
    route = (_request, response) => { sse(response, frame({ type: 'delta', text: 'Hi' })); setTimeout(() => response.write(finalFrame), 30) }
    const harness = composerHarness()
    const stop = new Promise<void>(resolve => {
      const original = harness.context.appendToMessageContent
      harness.context.appendToMessageContent = (id, text) => { original(id, text); harness.context.stopReply.current?.(); resolve() }
    })
    const result = await runComposerStream({ ...harness.context, createTransport: (_request, reply) => transport(reply) }, { ...attemptedSend(), messageCost: 1 })
    await stop
    await settle()
    expect(result).toEqual({ kind: 'cancelled' })
    expect(unhandled).toEqual([])
    harness.context.queryClient.clear()
  })

  it('raises no unhandled rejection when a stop lands while the request is opening', async () => {
    route = (_request, response) => setTimeout(() => sse(response, finalFrame), 100)
    const harness = composerHarness()
    const running = runComposerStream({ ...harness.context, createTransport: (_request, reply) => transport(reply) }, { ...attemptedSend(), messageCost: 1 })
    await new Promise(resolve => setTimeout(resolve, 50))
    harness.context.stopReply.current?.()
    expect(await running).toEqual({ kind: 'cancelled' })
    await settle()
    expect(hits).toBe(1)
    expect(unhandled).toEqual([])
    harness.context.queryClient.clear()
  })

  it('raises no unhandled rejection when the account changes while the request is opening', async () => {
    route = (_request, response) => setTimeout(() => sse(response, frame({ type: 'delta', text: 'Hi' })), 50)
    const { result } = await send(({ replaceAccount }) => setTimeout(replaceAccount, 10))
    expect(result).toEqual({ kind: 'cancelled' })
    expect(unhandled).toEqual([])
  })

  it('raises no unhandled rejection when the account changes mid-stream', async () => {
    route = (_request, response) => { sse(response, frame({ type: 'delta', text: 'Hi' })); setTimeout(() => response.write(finalFrame), 30) }
    const harness = composerHarness()
    const original = harness.context.appendToMessageContent
    harness.context.appendToMessageContent = (id, text) => { original(id, text); harness.replaceAccount() }
    const result = await runComposerStream({ ...harness.context, createTransport: (_request, reply) => transport(reply) }, { ...attemptedSend(), messageCost: 1 })
    await settle()
    expect(result).toEqual({ kind: 'cancelled' })
    expect(unhandled).toEqual([])
    harness.context.queryClient.clear()
  })
})

describe('card answer send beside cached habit queries with no query function', () => {
  const restored = habitKeys.list({ dateFrom: '2026-12-17', dateTo: '2026-12-17', completeDay: true, includeOverdue: false })
  const blockId = choiceBlockFixture.blockId
  const failed = { type: 'error', status: 500, error: 'Unavailable', code: 'AI_UNAVAILABLE' }
  const final = { type: 'final', response: { aiMessage: 'Simplified', actions: [] } }

  async function answerCard(event: object, { reconciliationPending }: { reconciliationPending: boolean }) {
    const { context } = composerHarness()
    context.queryClient.setQueryData(restored, [])
    context.queryClient.setQueryData(habitKeys.listTotalCount({ dateFrom: '2026-12-17' }), 0)
    context.addMessage({ id: 'card', role: 'ai', content: '', timestamp: new Date(), parts: [{ type: 'block', kind: 'choice', block: choiceBlockFixture }] })
    if (reconciliationPending) context.turnReconciliation.observe({ kind: 'error', status: 500, error: 'Unavailable', code: null })
    const open = vi.fn(async () => ({ kind: 'stream' as const, chunks: (async function* () { yield `data: ${JSON.stringify(event)}\n\n` })() }))
    const reportFailure = vi.fn()
    const result = await new BlockAnswerSubmission().send({ kind: 'choice', answer: { blockId, selectedIds: [], freeText: 'Fewer pages' }, labels: [] }, {
      reportFailure, isOnline: true, atMessageLimit: false, locale: 'en', getChat: context.getChat, createMessageId: context.createMessageId,
      conversation: { astraConversationOpen: true, setAstraConversationOpen: vi.fn() },
      onAllowanceExceeded: vi.fn(), onDailyBudgetExceeded: vi.fn(), beginSend: vi.fn(), refreshProfile: vi.fn(async () => {}),
      run: (request, onAccepted) => runComposerStream({ ...context, createTransport: (_request, _reply, accepted) => async () => { accepted?.(); return open() } }, request, onAccepted),
      words: { answered: content => content, closed: 'closed', alreadyAnswered: 'already answered' },
    })
    const card = context.getChat().messages.find(message => message.id === 'card')
    const stale = context.queryClient.getQueryState(restored)?.isInvalidated
    context.queryClient.clear()
    return { result, open, reportFailure, card, stale }
  }

  it('sends the answer once and settles the card when a reconciliation is pending', async () => {
    const { result, open, reportFailure, card, stale } = await answerCard(final, { reconciliationPending: true })
    expect(result).toEqual({ ok: true })
    expect(open).toHaveBeenCalledOnce()
    expect(reportFailure).not.toHaveBeenCalled()
    expect(card?.blockAnswers?.[blockId]).toMatchObject({ answered: true, text: 'Fewer pages' })
    expect(stale).toBe(true)
  })

  it('reports the status of a turn that the server ends with an error, not the refetch after it', async () => {
    const { result, reportFailure } = await answerCard(failed, { reconciliationPending: false })
    expect(result).toEqual({ ok: false, status: 500, code: 'AI_UNAVAILABLE' })
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
      tags: expect.objectContaining({ status: '500', code: 'AI_UNAVAILABLE' }), extra: { cause: 'none' },
    }))
  })
})
