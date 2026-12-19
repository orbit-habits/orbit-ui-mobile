import React from 'react'
import * as SecureStore from 'expo-secure-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onlineManager, QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys, subscriptionKeys } from '@orbit/shared/query'
import { getFriendlyErrorKey } from '@orbit/shared/utils'
import { useDateInterpretation } from '@/hooks/use-date-interpretation'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { advanceAccountGeneration } from '@/lib/session-epoch'

const TestRenderer = require('react-test-renderer')
const reply = { date: '2026-10-26', referenceDate: '2026-10-20' }
const allowance = [profileKeys.detail(), subscriptionKeys.status()]
let refetched: (readonly unknown[])[] = []
const refreshed = (client: QueryClient) => ({ invalidated: client.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey), refetched: allowance.filter((key) => refetched.includes(key)) })
let requests: { method: string; path: string; body: unknown }[] = []
let answer: () => Response | Promise<Response>
let mutation!: ReturnType<typeof useDateInterpretation>
function Harness() { mutation = useDateInterpretation(); return null }

async function mount() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  for (const key of [profileKeys.detail(), subscriptionKeys.status(), subscriptionKeys.plans(), habitKeys.lists(), [...profileKeys.all, 'other']]) client.setQueryData(key, {})
  refetched = []
  for (const key of allowance) new QueryObserver(client, { queryKey: key, queryFn: () => { refetched.push(key); return new Promise<never>(() => {}) }, staleTime: Infinity, networkMode: 'always' }).subscribe(() => {})
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  return { getMutation: () => mutation, tree, client }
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

beforeEach(async () => {
  requests = []; answer = () => Response.json(reply); onlineManager.setOnline(true); await setToken('access-token')
  vi.stubGlobal('fetch', (u: string, i?: RequestInit) => { requests.push({ method: i?.method ?? 'GET', path: new URL(u, 'http://localhost').pathname, body: typeof i?.body === 'string' ? JSON.parse(i.body) : null }); return Promise.resolve(answer()) })
})
afterEach(async () => { onlineManager.setOnline(true); vi.unstubAllGlobals(); await clearAllTokens() })
describe('direct metered date transport', () => {
  it.each([true, false])('settles offline without replay and requires a fresh consultation: initially online %s', async (initiallyOnline) => {
    const harness = await mount()
    try {
      await TestRenderer.act(async () => {
        const execution = observeExecution(harness.client)
        onlineManager.setOnline(initiallyOnline)
        const input = { phrase: 'after vacation', language: 'en' }
        const attempt = harness.getMutation().mutateAsync(input).catch((error: unknown) => error)
        onlineManager.setOnline(false)
        const offline = { ...await execution, transportCalls: requests.length }
        onlineManager.setOnline(true)
        await harness.client.resumePausedMutations()
        const outcome = await attempt
        expect({ offline, callsAfterReconnect: requests.length }).toEqual({
          offline: { status: 'error', isPaused: false, transportCalls: 0 }, callsAfterReconnect: 0,
        })
        expect(outcome).toBeInstanceOf(TypeError)
        expect(getFriendlyErrorKey(outcome, 'habits.form.aiSuggestError', 'habit')).toBe('habits.form.aiSuggestError')
        expect(refreshed(harness.client)).toEqual({ invalidated: allowance, refetched: allowance })
        expect(await harness.getMutation().mutateAsync(input)).toEqual(reply)
        expect(requests).toEqual([{ method: 'POST', path: API.habits.interpretDate, body: input }])
      })
    } finally {
      await TestRenderer.act(() => harness.tree.unmount())
      harness.client.clear()
    }
  })
  it('does not send an aborted consultation', async () => {
    const harness = await mount()
    const abort = new AbortController()
    abort.abort()
    try {
      await TestRenderer.act(async () => {
        await expect(harness.getMutation().mutateAsync({ phrase: 'after vacation', language: 'en', signal: abort.signal })).rejects.toThrow('Date consultation cancelled')
      })
      expect(requests).toEqual([])
    } finally {
      await TestRenderer.act(() => harness.tree.unmount())
      harness.client.clear()
    }
  })
  it.each(['ok', 'failure', 'malformed'] as const)('validates response and refreshes allowance on terminal %s with no retry', async (mode) => {
    if (mode === 'failure') answer = () => Response.json({ error: 'provider failed' }, { status: 502 })
    if (mode === 'malformed') answer = () => Response.json({ date: 123 })
    const harness = await mount()
    const input = { phrase: 'after vacation', language: 'en' }
    await TestRenderer.act(async () => {
      const attempt = harness.getMutation().mutateAsync(input)
      if (mode === 'failure') await expect(attempt).rejects.toThrow('provider failed')
      else if (mode === 'malformed') await expect(attempt).rejects.toMatchObject({ code: 'INVALID_RESPONSE_SCHEMA' })
      else expect(await attempt).toEqual(reply)
    })
    expect(requests).toEqual([{ method: 'POST', path: API.habits.interpretDate, body: input }])
    expect(refreshed(harness.client)).toEqual({ invalidated: allowance, refetched: allowance })
    await TestRenderer.act(() => harness.tree.unmount())
  })
  it('does not charge a replacement account when it changes before mutation execution', async () => {
    const harness = await mount()
    const read = vi.spyOn(SecureStore, 'getItemAsync')
    await TestRenderer.act(async () => {
      const pending = harness.getMutation().mutateAsync({ phrase: 'after vacation', language: 'en' })
      advanceAccountGeneration()
      await expect(pending).rejects.toThrow('Account changed')
    })
    expect(read).not.toHaveBeenCalled(); read.mockRestore()
    expect(requests).toEqual([])
    expect(refreshed(harness.client)).toEqual({ invalidated: [], refetched: [] })
    await TestRenderer.act(() => harness.tree.unmount())
  })
  it('sends nothing when the account changes while the token is read', async () => {
    const harness = await mount()
    let release: (() => void) | undefined
    const read = SecureStore.getItemAsync
    const spy = vi.spyOn(SecureStore, 'getItemAsync').mockImplementationOnce(async (key) => { await new Promise<void>((resolve) => { release = resolve }); return read(key) })
    let pending!: Promise<unknown>
    TestRenderer.act(() => { pending = harness.getMutation().mutateAsync({ phrase: 'after vacation', language: 'en' }).catch((error: unknown) => error) })
    await vi.waitFor(() => expect(release).toBeDefined()); spy.mockRestore()
    advanceAccountGeneration()
    await TestRenderer.act(async () => { release!(); expect(await pending).toMatchObject({ message: 'Account changed' }) })
    expect(requests).toEqual([]); expect(refreshed(harness.client)).toEqual({ invalidated: [], refetched: [] })
    await TestRenderer.act(() => harness.tree.unmount())
  })
  it('invalidates neither allowance cache after an account switch', async () => {
    let finish!: (value: Response) => void
    answer = () => new Promise((resolve) => { finish = resolve })
    const harness = await mount()
    let pending!: Promise<unknown>
    TestRenderer.act(() => { pending = harness.getMutation().mutateAsync({ phrase: 'after vacation', language: 'en' }) })
    await vi.waitFor(() => expect(requests).toHaveLength(1))
    advanceAccountGeneration()
    await TestRenderer.act(async () => { finish(Response.json(reply)); await pending })
    expect(refreshed(harness.client)).toEqual({ invalidated: [], refetched: [] })
    await TestRenderer.act(() => harness.tree.unmount())
  })
})
