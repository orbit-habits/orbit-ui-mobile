import { blockCloseOutcome } from './block-answer'

/** A small state that React reads with `useSyncExternalStore`. */
export class StateStore<State> {
  private readonly listeners = new Set<() => void>()
  constructor(protected state: State) {}
  getSnapshot = (): State => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  protected update(patch: Partial<State>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }
}

interface AnswerCardState {
  settled: { text: string; answered: boolean } | null
  error: string | null
}

/** The part that each card with an answer has: it closes, and it settles after its answer. */
export class AnswerCardStore<State extends AnswerCardState> extends StateStore<State> {
  /** True only after this controller's own submit settles the card while the focus did not move elsewhere, because only then did the focus sit inside it. */
  focusWhenClosed = false

  private updateCard(patch: Partial<AnswerCardState>): void {
    this.update(patch as Partial<State>)
  }

  /** Closes the card at once and asks the API to keep it closed. A failure reopens the card with its answers kept. */
  protected async closeCard(requestClose: () => Promise<Parameters<typeof blockCloseOutcome>[0]>, words: { closed: string; alreadyAnswered: string; error: string }): Promise<void> {
    this.updateCard({ settled: { text: words.closed, answered: false }, error: null })
    const reopen = () => { this.updateCard({ settled: null, error: words.error }) }
    try {
      const outcome = blockCloseOutcome(await requestClose())
      if (outcome === 'alreadyAnswered') this.updateCard({ settled: { text: words.alreadyAnswered, answered: false } })
      else if (outcome === 'error') reopen()
    } catch { reopen() }
  }

  protected settleSubmit(text: string, answered: boolean, focusMovedAway?: () => boolean): void {
    this.focusWhenClosed = !(focusMovedAway?.() ?? false)
    this.updateCard({ settled: { text, answered } })
  }
}
