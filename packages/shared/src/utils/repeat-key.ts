/**
 * The idempotency key of a create that a person may press again. The same answers keep the key, so the API gives back what the first press made,
 * also when its answer never came. New answers get a new key. https://github.com/orbit-habits/orbit-tickets/issues/3167
 */
export function createRepeatKey(newKey: () => string): { keyFor: (answers: unknown) => string; forget: () => void } {
  let held: { key: string; answers: string } | null = null
  return {
    keyFor(answers: unknown): string {
      const text = JSON.stringify(answers)
      if (held?.answers !== text) held = { key: newKey(), answers: text }
      return held.key
    },
    forget(): void {
      held = null
    },
  }
}

/** True when a failed change may still have reached the API: no answer, a lost connection, or a server error. */
export function isUnknownOutcome(status: number | undefined): boolean {
  return status === undefined || status >= 500 || status === 408
}
