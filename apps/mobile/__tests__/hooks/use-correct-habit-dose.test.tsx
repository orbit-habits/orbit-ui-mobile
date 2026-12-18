import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { habitKeys } from '@orbit/shared/query'
import { stubApiFetch } from '@/__tests__/support/api-fetch'
import { useCorrectHabitDose } from '@/hooks/use-correct-habit-dose'
import { advanceSessionEpoch } from '@/lib/session-epoch'
const TestRenderer = require('react-test-renderer')
afterEach(() => vi.unstubAllGlobals())
function mount(client: QueryClient) {
  const handle: { mutation?: ReturnType<typeof useCorrectHabitDose>; tree?: ReturnType<typeof TestRenderer.create> } = {}
  function Harness() { handle.mutation = useCorrectHabitDose('habit'); return null }
  TestRenderer.act(() => { handle.tree = TestRenderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  return handle
}
it('sends no dose correction when the session changed before the call', async () => {
  const requests = stubApiFetch()
  const client = new QueryClient()
  const handle = mount(client)
  const request = handle.mutation!.mutateAsync({ logId: 'log', takenAtUtc: '2026-10-29T02:00:30.125Z' })
  advanceSessionEpoch()
  await TestRenderer.act(async () => { await expect(request).rejects.toThrow('Account changed') })
  expect(requests).toEqual([])
  TestRenderer.act(() => handle.tree!.unmount())
  client.clear()
})
it('corrects one dose and refreshes authoritative habit reads', async () => {
  const requests = stubApiFetch()
  const client = new QueryClient()
  client.setQueryData(habitKeys.lists(), [])
  client.setQueryData(habitKeys.logs('habit'), [])
  let mutation: ReturnType<typeof useCorrectHabitDose>
  function Harness() { mutation = useCorrectHabitDose('habit'); return null }
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={client}><Harness /></QueryClientProvider>) })
  const input = { logId: 'log', takenAtUtc: '2026-10-29T02:00:30.125Z' }
  await TestRenderer.act(async () => { await mutation.mutateAsync(input) })
  expect(requests).toEqual([{ method: 'PATCH', path: '/api/habits/habit/logs/log/dose', body: { takenAtUtc: input.takenAtUtc } }])
  expect(client.getQueryState(habitKeys.lists())?.isInvalidated).toBe(true)
  expect(client.getQueryState(habitKeys.logs('habit'))?.isInvalidated).toBe(true)
  TestRenderer.act(() => tree.unmount())
  client.clear()
})
