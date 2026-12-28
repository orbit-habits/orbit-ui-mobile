'use client'

import * as Sentry from '@sentry/nextjs'
import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  consumeAccountEventStream, applyAccountEvent, invalidateAccountQueriesAtFailure, invalidateAccountQueriesBefore,
} from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { useAuthStore } from '@/stores/auth-store'
import { fetchWithUpgradeGuidance, sessionAwareFetch } from './api-fetch'
import { reportModuleLoadError } from './report-module-load-error'
import { getAccountEventOrigin, setAccountEventOrigin } from '@orbit/shared/query'

// WHY: the page starts at its navigation, and its first account read leaves after this module runs: https://developer.mozilla.org/en-US/docs/Web/API/Performance/timeOrigin
const APP_START = { startedAt: performance.timeOrigin, firstReadAt: Date.now() }

// WHY: the conversation code loads with the first event, so the event connection starts without it. https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/import
const syncConversation = () => { void import('./conversation-history').then(({ conversationHistory }) => conversationHistory.sync()).catch(reportModuleLoadError) }

interface TicketResponse { ticket: string; apiBase: string }

export function AccountEventConnection(): null {
  const queryClient = useQueryClient()
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  useEffect(() => {
    if (!isAuthenticated) return
    let controller: AbortController | null = null
    let lastEventId: string | null = null
    let resumed = false
    function close() {
      controller?.abort()
      controller = null
      setAccountEventOrigin(null)
    }
    function syncVisibility() {
      close()
      if (document.visibilityState !== 'visible') return
      controller = new AbortController()
      const connectionSignal = controller.signal
      void consumeAccountEventStream({
        appStart: APP_START,
        signal: connectionSignal,
        lastEventId,
        resumed,
        open: async (signal, lastEventId, readAge) => {
          const ticketResponse = await sessionAwareFetch(API.events.ticket, { method: 'POST', signal, cache: 'no-store' })
          if (ticketResponse.status === 401 && !useAuthStore.getState().isAuthenticated) return { sessionRejected: true }
          if (!ticketResponse.ok) return ticketResponse
          const { ticket, apiBase } = await ticketResponse.json() as TicketResponse
          const url = new URL(API.events.stream, apiBase)
          url.searchParams.set('ticket', ticket)
          const age = readAge()
          if (age !== null) url.searchParams.set('since', String(age))
          return fetchWithUpgradeGuidance(url, {
            signal,
            cache: 'no-store',
            headers: lastEventId ? { 'Last-Event-ID': lastEventId } : undefined,
          })
        },
        onError: (error) => Sentry.captureException(error),
        onOpen: (coveredSince, hasReplayCursor) => invalidateAccountQueriesBefore(queryClient, coveredSince, hasReplayCursor),
        onFirstFailure: (failedAt) => invalidateAccountQueriesAtFailure(queryClient, failedAt, connectionSignal),
        onReconnect: () => setAccountEventOrigin(null),
        onEvent: (event) => {
          if (event.id) lastEventId = event.id
          if (event.type === 'ready') setAccountEventOrigin(event.connectionId)
          applyAccountEvent(queryClient, event, getAccountEventOrigin(), syncConversation)
        },
      })
      resumed = true
    }
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('pagehide', close)
    window.addEventListener('pageshow', syncVisibility)
    syncVisibility()
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('pagehide', close)
      window.removeEventListener('pageshow', syncVisibility)
      close()
    }
  }, [isAuthenticated, queryClient])
  return null
}
