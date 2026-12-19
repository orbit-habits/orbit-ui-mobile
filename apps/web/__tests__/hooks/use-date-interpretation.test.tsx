import { useAuthStore } from '@/stores/auth-store'
import { it, expect, vi, beforeEach, afterEach } from 'vitest'
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
import { renderHook, waitFor } from '@testing-library/react'
import { onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { getFriendlyErrorKey } from '@orbit/shared/utils'
import React from 'react'
import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import { useDateInterpretation } from '@/hooks/use-date-interpretation'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: ACCOUNT_A_ACCESS_TOKEN } : undefined) }) }))
const allowance = [profileKeys.detail(), subscriptionKeys.status()]
let refetched: (readonly unknown[])[] = []
const refreshed = (client: QueryClient) => ({ invalidated: client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey), refetched: allowance.filter((key) => refetched.includes(key)) })
let requests: { method: string; path: string; body: unknown }[] = []
let answer: () => Response | Promise<Response>

function createClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  for (const key of [profileKeys.detail(), subscriptionKeys.status(), subscriptionKeys.plans(), habitKeys.lists(), [...profileKeys.all, 'other']]) client.setQueryData(key, {})
  refetched = []
  for (const key of allowance) new QueryObserver(client, { queryKey: key, queryFn: () => { refetched.push(key); return new Promise<never>(() => {}) }, staleTime: Infinity, networkMode: 'always' }).subscribe(() => {})
  return client
}

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

function observeExecution(client: QueryClient) {
  return new Promise<{ status: string; isPaused: boolean }>((resolve) => {
    const unsubscribe = client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || !['pause', 'error', 'success'].includes(event.action.type)) return
      unsubscribe()
      resolve({ status: event.mutation.state.status, isPaused: event.mutation.state.isPaused })
    })
  })
}

const reply = { date: '2026-10-26', referenceDate: '2026-10-20' }
beforeEach(() => {
  onlineManager.setOnline(true); requests = []; answer = () => Response.json(reply)
  vi.stubGlobal('fetch', (u: string, i?: RequestInit) => { requests.push({ method: i?.method ?? 'GET', path: new URL(u, 'http://localhost').pathname, body: typeof i?.body === 'string' ? JSON.parse(i.body) : null }); return Promise.resolve(answer()) })
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
})
afterEach(() => { onlineManager.setOnline(true); vi.unstubAllGlobals() })

it.each([true, false])('settles offline without replay and requires a fresh consultation: initially online %s', async (initiallyOnline) => {
  const client = createClient()
  const { result, unmount } = renderHook(() => useDateInterpretation(), { wrapper: createWrapper(client) })
  const execution = observeExecution(client)
  onlineManager.setOnline(initiallyOnline)
  const input = { phrase: 'after vacation', language: 'en' }
  const attempt = result.current.mutateAsync(input).catch((error: unknown) => error)
  onlineManager.setOnline(false)
  const offline = { ...await execution, transportCalls: requests.length }
  onlineManager.setOnline(true)
  await client.resumePausedMutations()
  const outcome = await attempt
  try {
    expect({ offline, callsAfterReconnect: requests.length }).toEqual({
      offline: { status: 'error', isPaused: false, transportCalls: 0 }, callsAfterReconnect: 0,
    })
    expect(outcome).toBeInstanceOf(TypeError)
    expect(getFriendlyErrorKey(outcome, 'habits.form.aiSuggestError', 'habit')).toBe('habits.form.aiSuggestError')
    expect(refreshed(client)).toEqual({ invalidated: allowance, refetched: allowance })
    expect(await result.current.mutateAsync(input)).toEqual(reply)
    expect(requests).toEqual([{ method: 'POST', path: API.habits.interpretDate, body: input }])
  } finally {
    unmount()
    client.clear()
  }
})

it('does not send an aborted consultation', async () => {
  const client = createClient()
  const { result, unmount } = renderHook(() => useDateInterpretation(), { wrapper: createWrapper(client) })
  const abort = new AbortController()
  abort.abort()
  try {
    await expect(result.current.mutateAsync({ phrase: 'after vacation', language: 'en', signal: abort.signal })).rejects.toThrow('Date consultation cancelled')
    expect(requests).toEqual([])
  } finally {
    unmount()
    client.clear()
  }
})

it.each([false, true])('refreshes allowance after terminal success or failure: %s without replay', async (failure) => {
  if (failure) answer = () => Response.json({ error: 'provider failed' }, { status: 502 })
  const client = createClient()
  const { result } = renderHook(() => useDateInterpretation(), { wrapper: createWrapper(client) })
  const attempt = result.current.mutateAsync({ phrase: 'after vacation', language: 'en' })
  if (failure) await expect(attempt).rejects.toThrow('provider failed')
  else expect(await attempt).toEqual(reply)
  expect(requests).toEqual([{ method: 'POST', path: API.habits.interpretDate, body: { phrase: 'after vacation', language: 'en' } }])
  expect(refreshed(client)).toEqual({ invalidated: allowance, refetched: allowance })
})

it('does not apply an old account allowance refresh to a replacement account', async () => {
  let finish!: (value: Response) => void
  answer = () => new Promise((resolve) => { finish = resolve })
  const client = createClient()
  const { result } = renderHook(() => useDateInterpretation(), { wrapper: createWrapper(client) })
  const pending = result.current.mutateAsync({ phrase: 'after vacation', language: 'en' })
  await waitFor(() => expect(requests).toHaveLength(1))
  useAuthStore.getState().setAuth({ userId: 'account-b', name: 'Blair', email: 'blair@example.com' })
  finish(Response.json(reply))
  await pending
  expect(refreshed(client)).toEqual({ invalidated: [], refetched: [] })
  client.clear()
  await expect(result.current.mutateAsync({ phrase: 'after vacation', language: 'en' })).rejects.toMatchObject({ status: 409 })
  expect(requests).toHaveLength(1)
})
