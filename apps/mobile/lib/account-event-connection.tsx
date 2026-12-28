import { useEffect, useRef, useState } from 'react'
import { AppState, type AppStateStatus } from 'react-native'
import { useQueryClient } from '@tanstack/react-query'
import {
  consumeAccountEventStream,
  getAccountEventOrigin,
  applyAccountEvent,
  invalidateAccountQueriesAtFailure,
  invalidateAccountQueriesBefore,
  setAccountEventOrigin,
} from '@orbit/shared/query'
import { useAuthStore } from '@/stores/auth-store'
import { captureError } from './sentry'
import { openAccountEventStream } from './account-event-stream'
import { readNativeStart } from './native-start'

// WHY: the native start comes before the JavaScript, and the first account read leaves after this module runs: https://github.com/facebook/react-native/blob/main/packages/react-native/src/private/webapis/performance/ReactNativeStartupTiming.js
const firstReadAt = Date.now()
const APP_START = { startedAt: Math.min(readNativeStart() ?? firstReadAt, firstReadAt), firstReadAt }

// WHY: the conversation code loads with the first event, so the event connection starts without it. https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import
const syncConversation = () => { void import('./conversation-history').then(({ conversationHistory }) => conversationHistory.sync()).catch(captureError) }

export function AccountEventConnection(): null {
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState)
  const lastEventId = useRef<string | null>(null)
  const resumed = useRef(false)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState)
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    if (!isAuthenticated) {
      lastEventId.current = null
      resumed.current = false
      return
    }
    if (appState !== 'active') return
    const controller = new AbortController()
    void consumeAccountEventStream({
      appStart: APP_START,
      signal: controller.signal,
      lastEventId: lastEventId.current,
      resumed: resumed.current,
      open: openAccountEventStream,
      onError: captureError,
      onOpen: (coveredSince, hasReplayCursor) => invalidateAccountQueriesBefore(queryClient, coveredSince, hasReplayCursor),
      onFirstFailure: (failedAt) => invalidateAccountQueriesAtFailure(queryClient, failedAt, controller.signal),
      onReconnect: () => setAccountEventOrigin(null),
      onEvent: (event) => {
        if (event.id) lastEventId.current = event.id
        if (event.type === 'ready') setAccountEventOrigin(event.connectionId)
        applyAccountEvent(queryClient, event, getAccountEventOrigin(), syncConversation)
      },
    })
    resumed.current = true
    return () => {
      controller.abort()
      setAccountEventOrigin(null)
    }
  }, [appState, isAuthenticated, queryClient])

  return null
}
