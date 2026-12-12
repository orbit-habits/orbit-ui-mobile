import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { habitKeys } from '@orbit/shared/query'
import { clearAllTokens, setToken } from '@/lib/secure-store'
import { useCorrectHabitDose } from '@/hooks/use-correct-habit-dose'
import { advanceSessionEpoch } from '@/lib/session-epoch'
const TestRenderer = require('react-test-renderer')
const requests: { method: string; path: string; body: unknown }[] = []
async function stubUpstream(respond: (path: string) => Response | Promise<Response> = () => new Response(null, { status: 204 })) {
  requests.length = 0
  await setToken('access-token')
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const path = new URL(input, 'http://localhost').pathname
    requests.push({ method: init?.method ?? 'GET', path, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null })
    return Promise.resolve(respond(path))
  })
}
const releaseUpstream = async () => { vi.unstubAllGlobals(); await clearAllTokens() }
afterEach(releaseUpstream)
it('corrects one dose and refreshes authoritative habit reads', async () => {
  await stubUpstream()
  const client = new QueryClient()
  client.setQueryData(habitKeys.lists(), [])
  let mutation: ReturnType<typeof useCorrectHabitDose>
  function Harness() { mutation = useCorrectHabitDose('habit'); return null }
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  const input = { logId: 'log', takenAtUtc: '2026-10-29T02:00:30.125Z' }
  await TestRenderer.act(async () => { await mutation.mutateAsync(input) })
  expect(requests).toEqual([{ method: 'PATCH', path: '/api/habits/habit/logs/log/dose', body: { takenAtUtc: input.takenAtUtc } }])
  expect(client.getQueryState(habitKeys.lists())?.isInvalidated).toBe(true)
  client.setQueryData(habitKeys.lists(), [])
  await TestRenderer.act(async () => { requests.length = 0; const stale = mutation.mutateAsync(input); advanceSessionEpoch(); await expect(stale).rejects.toThrow('Account changed') })
  expect(requests).toEqual([])
  expect(client.getQueryState(habitKeys.lists())?.isInvalidated).toBe(false)
  TestRenderer.act(() => tree.unmount())
  client.clear()
})
