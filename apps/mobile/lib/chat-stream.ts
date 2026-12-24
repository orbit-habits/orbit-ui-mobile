import { fetch as expoFetch } from 'expo/fetch'
import { buildClientTimeZoneHeaders } from '@orbit/shared'
import { API } from '@orbit/shared/api'
import { getRequestToken } from './session-rotation'
import { useThrottleStore } from '@/stores/throttle-store'
import { getAccountEventOrigin } from './account-event-origin'

const API_BASE = process.env.EXPO_PUBLIC_API_BASE ?? 'https://api.useorbit.org'

type FetchResponse = Awaited<ReturnType<typeof expoFetch>>

async function executeStreamRequest(
  formData: FormData,
  signal: AbortSignal,
  token: string | null,
  turnKey?: string,
): Promise<FetchResponse> {
  const eventOrigin = getAccountEventOrigin()
  const headers: Record<string, string> = {
    ...buildClientTimeZoneHeaders(),
    ...(turnKey ? { 'Idempotency-Key': turnKey } : {}),
    ...(eventOrigin ? { 'X-Orbit-Event-Origin': eventOrigin } : {}),
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const response = await expoFetch(`${API_BASE}${API.chat.stream}`, {
    method: 'POST',
    headers,
    body: formData,
    signal,
  })
  if (response.status === 429) {
    useThrottleStore.getState().show(response.status, await response.clone().json().catch(() => null))
  }
  return response
}

/**
 * Opens the chat SSE stream via expo/fetch — React Native's built-in fetch
 * cannot expose a readable response body. Mirrors apiClient's auth handling:
 * SecureStore bearer token plus a single refresh-token rotation on 401.
 */
export async function openChatStream(
  formData: FormData,
  signal: AbortSignal,
  turnKey?: string,
): Promise<FetchResponse> {
  const token = await getRequestToken()
  const response = await executeStreamRequest(formData, signal, token, turnKey)

  if (response.status !== 401) return response

  const { refreshSessionToken } = await import('@/stores/auth-store')
  const refreshedToken = await refreshSessionToken()
  if (!refreshedToken) return response

  return executeStreamRequest(formData, signal, refreshedToken, turnKey)
}
