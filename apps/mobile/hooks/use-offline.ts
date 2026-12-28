import { isNetworkUnavailableError } from '@orbit/shared/utils'
import { useState, useEffect, useCallback } from 'react'
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo'
import { AppState, type AppStateStatus } from 'react-native'
import * as offlineQueue from '@/lib/offline-queue'
import {
  canAutoFlush,
  flushQueuedMutations,
  getReplayState,
  subscribeReplayState,
  type OfflineReplayState,
} from '@/lib/offline-mutations'
import { getCurrentConnectivity, setCachedConnectivity } from '@/lib/offline-runtime'
import { captureError } from '@/lib/sentry'
import type { QueuedMutation } from '@orbit/shared/types/sync'

interface UseOfflineReturn {
  isOnline: boolean
  pendingCount: number
  sendingCount: number
  hasFailed: boolean
  enqueue: (mutation: Omit<QueuedMutation, 'retries' | 'maxRetries'>) => void
  flush: () => Promise<void>
  isFlushing: boolean
  replayState: OfflineReplayState
}

export function useOffline(manageQueue = false): UseOfflineReturn {
  const [isOnline, setIsOnline] = useState(true)
  const [connectivityReady, setConnectivityReady] = useState(false)
  const [counts, setCounts] = useState({ notice: 0, sending: 0, replayable: 0 })
  const pendingCount = counts.notice
  const [hasFailed, setHasFailed] = useState(false)
  const [replayState, setReplayState] = useState(getReplayState)
  const isFlushing = replayState === 'flushing'

  // react-doctor-disable-next-line effect-needs-cleanup -- FP: the effect cleans up — `return () => unsubscribe()` invokes NetInfo's unsubscribe; RD only recognizes removeEventListener/subscription.remove(), not an unsubscribe callback. https://github.com/orbit-habits/orbit-ui-mobile/issues/243
  useEffect(() => {
    void getCurrentConnectivity().then((online) => {
      setCachedConnectivity(online)
      setIsOnline(online)
      setConnectivityReady(true)
    })

    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected === true && state.isInternetReachable !== false
      setCachedConnectivity(online)
      setIsOnline(online)
      setConnectivityReady(true)
    })
    return () => unsubscribe()
  }, [manageQueue])

  useEffect(() => {
    const unsubscribe = offlineQueue.subscribeQueueCount((all) => {
      const { notice, sending, replayable } = offlineQueue.queueCounts(all)
      setCounts((current) => current.notice === notice && current.sending === sending && current.replayable === replayable ? current : { notice, sending, replayable })
      setHasFailed(offlineQueue.getAll().some((mutation) => mutation.status === 'failed'))
    })
    return () => unsubscribe()
  }, [])

  useEffect(() => subscribeReplayState(setReplayState), [])

  const flush = useCallback(async () => {
    if (!canAutoFlush()) return
    try {
      await flushQueuedMutations()
    } catch (error) {
      if (!isNetworkUnavailableError(error)) captureError(error)
    } finally {
      const { notice, sending, replayable } = offlineQueue.queueCounts(offlineQueue.count())
      setCounts({ notice, sending, replayable })
    }
  }, [])

  useEffect(() => {
    if (
      manageQueue &&
      connectivityReady &&
      isOnline &&
      counts.replayable > 0 &&
      replayState === 'idle'
    ) {
      void flush()
    }
  }, [manageQueue, connectivityReady, isOnline, counts.replayable, replayState, flush])

  useEffect(() => {
    const handleAppState = (nextState: AppStateStatus) => {
      if (
        manageQueue &&
        connectivityReady &&
        nextState === 'active' &&
        isOnline &&
        counts.replayable > 0
      ) {
        void flush()
      }
    }
    const subscription = AppState.addEventListener('change', handleAppState)
    return () => subscription.remove()
  }, [manageQueue, connectivityReady, isOnline, counts.replayable, flush])

  const enqueue = useCallback(
    (mutation: Omit<QueuedMutation, 'retries' | 'maxRetries'>) => {
      offlineQueue.enqueue(mutation)
    },
    [],
  )

  return {
    isOnline,
    pendingCount,
    sendingCount: counts.sending,
    hasFailed: hasFailed || replayState === 'waiting-on-backoff',
    enqueue,
    flush,
    isFlushing,
    replayState,
  }
}
