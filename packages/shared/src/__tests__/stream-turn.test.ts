import { sendChatStreamTurn } from '../chat/send-stream-turn'
import { describe, expect, it, vi } from 'vitest'
import { ChatTurnReconciliation, getChatTurnFailure, needsNewChatTurn } from '../chat/stream-turn'

const turnId = 'fe4a8c19-9c97-481a-882d-ed7dea936ec0'
const started = (state = 'running', replayed = false) => ({ type: 'started', turnId, state, replayed })
const final = { type: 'final', response: { aiMessage: 'Reply', actions: [], operations: null, pendingOperations: null, policyDenials: null, correlationId: null, relatedSurfaces: null, habitList: null, goalList: null, metricsCard: null, periodInsight: null, daySummary: null, streak: null, calendar: null, recordLists: null, accountRows: null, followUps: null }, turnId, state: 'completed' }
const interrupted = { type: 'error', status: 503, error: 'The turn was interrupted. Its effects may be partial; do not resend it with another key.', code: 'CHAT_TURN_INTERRUPTED', turnId, state: 'interrupted' }
async function* events(...frames: unknown[]) {
  for (const event of frames) yield `data: ${JSON.stringify(event)}\n\n`
}
function setup() {
  const open = vi.fn()
  const callbacks = { onDelta: vi.fn(), onReset: vi.fn() }
  const options = { turn: { key: 'submitted-key', payload: { message: 'hello' } }, open, callbacks, isCancelled: () => false }
  return { open, callbacks, options }
}

describe('sendChatStreamTurn', () => {
  it.each([424, 429, 500])('does not resend a typed HTTP quota failure with status %s', async status => {
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'httpError', status, error: 'Try again later', code: 'AI_PROVIDER_QUOTA_EXHAUSTED' })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'httpError', code: 'AI_PROVIDER_QUOTA_EXHAUSTED' })
    expect(open).toHaveBeenCalledOnce()
  })

  it('resends an aborted body after parsing its acknowledgement and deltas', async () => {
    const { open, callbacks, options } = setup()
    async function* aborted() {
      yield* events(started(), { type: 'delta', text: 'Partial' })
      throw new DOMException('Body aborted', 'AbortError')
    }
    open.mockResolvedValueOnce({ kind: 'stream', chunks: aborted() })
      .mockResolvedValueOnce({ kind: 'stream', chunks: events(started('completed', true), final) })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'final' })
    expect(open).toHaveBeenCalledTimes(2)
    expect(callbacks.onDelta).toHaveBeenCalledExactlyOnceWith('Partial')
    expect(callbacks.onReset).not.toHaveBeenCalled()
  })

  it.each(['running', 'completed'])('joins a %s replay without clearing rendered deltas', async state => {
    const { open, callbacks, options } = setup()
    open.mockResolvedValueOnce({ kind: 'stream', chunks: events(started(), { type: 'delta', text: 'Partial' }) })
      .mockResolvedValueOnce({ kind: 'stream', chunks: events(started(state, true), final) })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'final', response: { aiMessage: 'Reply' } })
    expect(open).toHaveBeenCalledTimes(2)
    expect(open.mock.calls[1]?.[0]).toBe(open.mock.calls[0]?.[0])
    expect(callbacks.onDelta).toHaveBeenCalledExactlyOnceWith('Partial')
    expect(callbacks.onReset).not.toHaveBeenCalled()
  })
  it.each(['network', 'aborted body', 'server error'])('resends once after %s before acceptance', async failure => {
    const { open, options } = setup()
    if (failure === 'server error') open.mockResolvedValueOnce({ kind: 'httpError', status: 503, error: 'Unavailable', code: null })
    else open.mockRejectedValueOnce(failure === 'network' ? new TypeError('Disconnected') : new DOMException('Body aborted', 'AbortError'))
    open.mockResolvedValueOnce({ kind: 'stream', chunks: events(started(), final) })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'final' })
    expect(open).toHaveBeenCalledTimes(2)
  })
  it.each([final, interrupted, { type: 'error', status: 500, error: 'Unavailable' }])('does not resend terminal %j', async terminal => {
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'stream', chunks: events(started(), terminal) })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: terminal.type })
    expect(open).toHaveBeenCalledTimes(1)
  })
  it.each([400, 401, 403, 408, 409, 429])('does not resend HTTP %s', async status => {
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'httpError', status, error: 'The turn key belongs to another payload.', code: 'CHAT_TURN_KEY_CONFLICT' })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'httpError', status })
    expect(open).toHaveBeenCalledTimes(1)
  })
  it.each(['network', 'incomplete', 'server error'])('stops after the second %s failure', async failure => {
    const { open, options } = setup()
    if (failure === 'network') open.mockRejectedValue(new Error('Disconnected'))
    else if (failure === 'incomplete') open.mockImplementation(async () => ({ kind: 'stream', chunks: events(started()) }))
    else open.mockResolvedValue({ kind: 'httpError', status: 500, error: 'Unavailable', code: null })
    expect((await sendChatStreamTurn(options)).kind).toBe(failure === 'network' ? 'transportError' : failure === 'incomplete' ? 'incomplete' : 'httpError')
    expect(open).toHaveBeenCalledTimes(2)
  })
  it('does not resend after cancellation', async () => {
    const { open, options } = setup()
    let cancelled = false
    options.isCancelled = () => cancelled
    open.mockImplementation(async () => { cancelled = true; throw new DOMException('Cancelled', 'AbortError') })
    expect(await sendChatStreamTurn(options)).toEqual({ kind: 'cancelled' })
    expect(open).toHaveBeenCalledTimes(1)
  })
  it('does not resend if transport cleanup throws after final', async () => {
    const { open, options } = setup()
    async function* chunks() {
      try { yield* events(final) } finally { throw new Error('Close failed') }
    }
    open.mockResolvedValue({ kind: 'stream', chunks: chunks() })
    expect(await sendChatStreamTurn(options)).toMatchObject({ kind: 'transportError' })
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe('manual chat turn recovery', () => {
  it.each(['http', 'sse'] as const)('retires a daily ceiling refusal without resending over %s', async transport => {
    const { open, options } = setup()
    open.mockResolvedValue(transport === 'http'
      ? { kind: 'httpError', status: 400, error: 'Your daily AI safety budget has been reached. Please try again tomorrow.', code: 'AI_DAILY_BUDGET_EXCEEDED' }
      : { kind: 'stream', chunks: events({ type: 'error', status: 400, error: 'Daily budget reached', code: 'AI_DAILY_BUDGET_EXCEEDED' }) })
    const outcome = await sendChatStreamTurn(options)
    expect(outcome).toMatchObject({ status: 400, code: 'AI_DAILY_BUDGET_EXCEEDED' })
    expect(open).toHaveBeenCalledOnce()
    expect(needsNewChatTurn(outcome)).toBe(true)
  })

  it.each(['network', 'incomplete', 'server error'] as const)('retains the key after an unresolved %s', async failure => {
    const { open, options } = setup()
    if (failure === 'network') open.mockRejectedValue(new Error('Disconnected'))
    else if (failure === 'incomplete') open.mockImplementation(async () => ({ kind: 'stream', chunks: events(started()) }))
    else open.mockResolvedValue({ kind: 'httpError', status: 503, error: 'Unavailable', code: null })
    expect(needsNewChatTurn(await sendChatStreamTurn(options))).toBe(false)
  })

  it.each([final, interrupted, { type: 'error', status: 503, error: 'Provider unavailable' }])('retires a completed key for $type', async terminal => {
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'stream', chunks: events(started(), terminal) })
    expect(needsNewChatTurn(await sendChatStreamTurn(options))).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('retires a conflicting key', async () => {
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'httpError', status: 409, error: 'The turn key belongs to another payload.', code: 'CHAT_TURN_KEY_CONFLICT' })
    expect(needsNewChatTurn(await sendChatStreamTurn(options))).toBe(true)
  })

  it('holds reconciliation through failures and clears it after success', async () => {
    const recovery = new ChatTurnReconciliation()
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'stream', chunks: events(started(), interrupted) })
    recovery.observe(await sendChatStreamTurn(options))
    const refresh = vi.fn().mockRejectedValueOnce(new Error('Refetch unavailable')).mockResolvedValue(undefined)
    await expect(recovery.reconcile(refresh)).rejects.toThrow('Refetch unavailable')
    await recovery.reconcile(refresh)
    await recovery.reconcile(refresh)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('keeps the failure of a turn when the refresh after it fails, and tries the refresh again on the next send', async () => {
    const recovery = new ChatTurnReconciliation()
    const refresh = vi.fn().mockRejectedValueOnce(new Error('Not found')).mockResolvedValue(undefined)
    await expect(recovery.reconcileAfterTurn({ kind: 'error', status: 500, error: 'The AI is not answering', code: null }, refresh)).resolves.toBeUndefined()
    expect(recovery.isPending).toBe(true)
    await recovery.reconcileQuietly(refresh)
    expect(recovery.isPending).toBe(false)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('does not let an old account refresh clear a new account obligation', async () => {
    const recovery = new ChatTurnReconciliation()
    const { open, options } = setup()
    open.mockResolvedValue({ kind: 'stream', chunks: events(interrupted) })
    const outcome = await sendChatStreamTurn(options)
    recovery.observe(outcome)
    let complete!: () => void
    const reconciling = recovery.reconcile(() => new Promise<void>(resolve => { complete = resolve }))
    recovery.reset()
    const refresh = vi.fn(async () => {})
    await recovery.reconcile(refresh)
    expect(refresh).not.toHaveBeenCalled()
    recovery.observe(outcome)
    complete()
    await reconciling
    await recovery.reconcile(refresh)
    expect(refresh).toHaveBeenCalledOnce()
  })
})

describe('getChatTurnFailure', () => {
  it('names an incomplete stream with no unreadable frame as the cause', () => {
    expect(getChatTurnFailure({ kind: 'incomplete' }, 'Reply failed')).toEqual({ status: null, error: 'Reply failed', code: null, cause: 'incomplete' })
  })
})
