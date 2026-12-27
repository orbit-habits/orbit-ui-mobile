import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { count, subscribeQueueCount } from './offline-queue'
import { flushQueuedMutations, getReplayState, subscribeReplayState } from './offline-mutations'
import { getCurrentConnectivity } from './offline-runtime'
import { captureError } from './sentry'

export const SIGN_OUT_SEND_WAIT_MS = 5_000

/**
 * Sends the changes that wait on this device before a sign-out deletes them, and gives the number that is still
 * only here. With no connection it gives the number at once. With one it waits until the queue is empty, the
 * replay stops, or `waitMs` ends, whichever comes first. Each row counts, also one that is being sent now (#3164).
 */
export async function sendBeforeSignOut(waitMs = SIGN_OUT_SEND_WAIT_MS): Promise<number> {
  if (count() === 0) return 0
  const online = await getCurrentConnectivity()
  const waiting = count()
  if (!online || waiting === 0) return waiting
  return await new Promise<number>((resolve) => {
    let settled = false
    const cleanups: (() => void)[] = []
    const finish = () => {
      if (settled) return
      settled = true
      for (const cleanup of cleanups) cleanup()
      resolve(count())
    }
    const timer = setTimeout(finish, waitMs)
    cleanups.push(() => clearTimeout(timer))
    let replayStarted = false
    cleanups.push(subscribeQueueCount((left) => { if (left === 0) finish() }))
    if (getReplayState() === 'flushing') {
      const stopWatchingReplay = subscribeReplayState((state) => {
        if (state === 'flushing') replayStarted = true
        else if (replayStarted) finish()
      })
      cleanups.push(stopWatchingReplay)
      return
    }
    flushQueuedMutations()
      .catch((error: unknown) => { if (!isNetworkUnavailableError(error)) captureError(error) })
      .finally(finish)
  })
}
