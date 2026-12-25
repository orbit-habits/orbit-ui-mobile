import { captureError } from './sentry'

/**
 * A change that waits before it goes to the API: for the token refresh that holds the requests, or for an older
 * change of the same target, because the API must get both in the order in which the person made them. It waits in
 * memory, because a row in the queue tells a person who is online that the connection is gone.
 */
export interface HeldChange {
  save: () => Promise<string> | null
  /** Ends with the id of the queue row, once the change is in the offline queue. */
  saved: Promise<string> | null
  waitingFor: readonly string[]
  ended: Promise<void>
  end: () => void
}

const heldChanges = new Set<HeldChange>()

/** Holds a change until `releaseHeldChange` or `end`. `save` moves it to the offline queue, or returns null when it may not. */
export function holdChange(save: HeldChange['save']): HeldChange {
  let resolveEnded!: () => void
  const ended = new Promise<void>((resolve) => {
    resolveEnded = resolve
  })
  const change: HeldChange = {
    save,
    saved: null,
    waitingFor: [],
    ended,
    end: () => {
      heldChanges.delete(change)
      resolveEnded()
    },
  }
  heldChanges.add(change)
  return change
}

/** Call it directly before the request. From then on the API can have the change, so nothing may save it again. */
export function releaseHeldChange(change: HeldChange): void {
  heldChanges.delete(change)
}

/** The end of each change that already waits for one of these targets. */
export function findEarlierChanges(targets: readonly string[]): Promise<void>[] {
  return [...heldChanges]
    .filter((change) => change.waitingFor.some((target) => targets.includes(target)))
    .map((change) => change.ended)
}

/** Moves each held change to the offline queue, also one that starts during the call. Call it while the account still owns the session. */
export async function saveHeldChanges(): Promise<void> {
  for (const change of heldChanges) {
    change.saved ??= change.save()
    await change.saved?.catch(captureError)
  }
}
