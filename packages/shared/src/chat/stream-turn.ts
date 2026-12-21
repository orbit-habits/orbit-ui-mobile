import type { ChatStreamCallbacks, ChatStreamOutcome } from './sse-stream'

export interface PreparedChatTurn<Payload> {
  key: string
  payload: Payload
}

type ChatStreamConnection =
  | { kind: 'stream'; chunks: AsyncIterable<string> }
  | { kind: 'httpError'; status: number; error: string; code: string | null }

export type ChatTurnOutcome = ChatStreamOutcome | Exclude<ChatStreamConnection, { kind: 'stream' }>
  | { kind: 'cancelled' }
  | { kind: 'transportError'; error: unknown; terminalReceived: boolean }

export interface ChatTurnOptions<Payload> {
  turn: PreparedChatTurn<Payload>
  open: (turn: PreparedChatTurn<Payload>) => Promise<ChatStreamConnection>
  callbacks: ChatStreamCallbacks
  isCancelled: () => boolean
  isStopped?: () => boolean
}

export function isDailyBudgetRefusal(outcome: ChatTurnOutcome): boolean {
  return (outcome.kind === 'error' || outcome.kind === 'httpError') && outcome.code === 'AI_DAILY_BUDGET_EXCEEDED'
}

export function needsNewChatTurn(outcome: ChatTurnOutcome): boolean {
  return isDailyBudgetRefusal(outcome) || outcome.kind === 'final' || outcome.kind === 'error' ||
    (outcome.kind === 'transportError' && outcome.terminalReceived) ||
    (outcome.kind === 'httpError' && outcome.code === 'CHAT_TURN_KEY_CONFLICT')
}

export class ChatTurnReconciliation {
  private revision = 0
  private pendingRevision: number | null = null

  get isPending(): boolean {
    return this.pendingRevision !== null
  }

  reset(): void {
    this.revision += 1
    this.pendingRevision = null
  }

  observe(outcome: ChatTurnOutcome): void {
    if (outcome.kind === 'error' || (outcome.kind === 'transportError' && outcome.terminalReceived)) {
      this.revision += 1
      this.pendingRevision = this.revision
    }
  }

  async reconcileAfterTurn(outcome: ChatTurnOutcome, refresh: () => Promise<void>): Promise<void> {
    this.observe(outcome)
    if (isDailyBudgetRefusal(outcome)) return
    if (outcome.kind === 'final') await this.reconcile(refresh)
    else await this.reconcileQuietly(refresh)
  }

  /** A refresh that fails stays pending for the next try. It never decides the outcome of a turn or stops a send. */
  async reconcileQuietly(refresh: () => Promise<void>): Promise<void> {
    try {
      await this.reconcile(refresh)
    } catch {
      return
    }
  }

  async reconcile(refresh: () => Promise<void>): Promise<void> {
    const pendingRevision = this.pendingRevision
    if (pendingRevision === null) return
    await refresh()
    if (this.pendingRevision === pendingRevision) this.pendingRevision = null
  }
}

export function getChatTurnFailure(outcome: ChatTurnOutcome, fallbackError: string): { status: number | null; error: string; code: string | null; cause?: unknown } {
  if (outcome.kind === 'transportError') throw outcome.error
  if (outcome.kind === 'error' || outcome.kind === 'httpError') return { status: outcome.status, error: outcome.error, code: outcome.code }
  return { status: null, error: fallbackError, code: null, cause: outcome.kind === 'incomplete' ? outcome.unreadable ?? 'incomplete' : undefined }
}
