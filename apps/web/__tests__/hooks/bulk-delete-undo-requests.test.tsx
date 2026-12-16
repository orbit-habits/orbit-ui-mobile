import { apiCalls, requests, server, settle, startHabitListApi, stopHabitListApi, unexpectedRequests, type RecordedRequest } from '@/__tests__/support/habit-list-api'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { API, habitKeys, profileKeys, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useBulkDeleteHabits } from '@/hooks/use-habits'
import { useHabitDetail } from '@/hooks/use-habit-queries'
import { createQueryClient } from '@/lib/query-client'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ids = (count: number) => Array.from({ length: count }, (_, index) => uuid(index + 1))
const item = (index: number, habitId: string, failed = false) =>
  ({ index, habitId, status: failed ? 'Failed' : 'Success', error: failed ? 'Habit not found.' : null })
const bodyIds = (req: RecordedRequest) => (req.body as { habitIds: string[] }).habitIds
const respondWith = (failedIds: string[] = []) => (req: RecordedRequest) =>
  req.path === API.habits.bulk || req.path === API.habits.bulkRestore
    ? Response.json({ results: bodyIds(req).map((id, index) => item(index, id, failedIds.includes(id))) })
    : undefined

let client: QueryClient
const toasts: string[] = []
let unsubscribe: () => void

function mountDelete(items: HabitScheduleItem[]) {
  client = createQueryClient()
  client.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), items)
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children, React.createElement(AppToastHost))
  return renderHook(() => useBulkDeleteHabits(), { wrapper })
}
const mountRoots = (habitIds: string[]) => mountDelete(habitIds.map((id) => createMockHabitScheduleItem({ id, title: id })))
async function clickUndo() {
  await waitForLazyContent()
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'undo.action' })) })
}

beforeEach(() => {
  startHabitListApi('2026-09-12T09:00:00.000Z')
  toasts.length = 0
  unsubscribe = useAppToastStore.subscribe((state) => { if (state.currentToast && toasts.at(-1) !== state.currentToast.toast.message) toasts.push(state.currentToast.toast.message) })
})
afterEach(async () => {
  unsubscribe()
  await stopHabitListApi()
  expect(unexpectedRequests).toEqual([])
})

describe('bulk delete and undo at the network boundary', () => {
  it('deletes the selected roots with one bulk request and no single delete request', async () => {
    const habitIds = ids(2)
    server.handleWrite = respondWith()
    const { result } = mountRoots(habitIds)
    await act(async () => { await result.current.mutateAsync(habitIds) })
    await settle(client)
    expect(requests.filter((req) => req.method === 'DELETE').map((req) => `${req.method} ${req.path}`)).toEqual([`DELETE ${API.habits.bulk}`])
    expect(apiCalls('DELETE', API.habits.bulk)[0]!.body).toEqual({ habitIds })
  })

  it('restores only the habits that were deleted, with one bulk restore request', async () => {
    const [first, second, third] = ids(3) as [string, string, string]
    server.handleWrite = (req) => req.path === API.habits.bulk ? respondWith([second])(req) : respondWith()(req)
    const { result } = mountRoots([first, second, third])
    await act(async () => { await result.current.mutateAsync([first, second, third]) })
    await settle(client)
    expect(toasts).toEqual(['undo.habitsDeleted({"count":2})'])
    await clickUndo()
    await waitFor(() => expect(apiCalls('POST', API.habits.bulkRestore)).toHaveLength(1))
    expect(apiCalls('POST', API.habits.bulkRestore)[0]!.body).toEqual({ habitIds: [first, third] })
    expect(requests.filter((req) => req.method === 'POST')).toHaveLength(1)
  })

  it('restores a selected parent once when the response reports its child', async () => {
    const [parentId, childId] = ids(2) as [string, string]
    server.handleWrite = respondWith()
    const { result } = mountDelete([createMockHabitScheduleItem({ id: parentId, children: [createMockHabitScheduleChild({ id: childId })] })])
    await act(async () => { await result.current.mutateAsync([parentId, childId]) })
    await settle(client)
    await clickUndo()
    await waitFor(() => expect(apiCalls('POST', API.habits.bulkRestore)).toHaveLength(1))
    expect(apiCalls('POST', API.habits.bulkRestore)[0]!.body).toEqual({ habitIds: [parentId] })
  })

  it('shows no undo toast when the whole request fails, and marks the ids as ambiguous', async () => {
    const habitIds = ids(1)
    server.handleWrite = () => Response.json({ error: 'rejected' }, { status: 500 })
    const { result } = mountRoots(habitIds)
    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>
    await act(async () => { outcome = await result.current.mutateAsync(habitIds) })
    await settle(client)
    expect(toasts).toEqual([])
    expect(outcome).toMatchObject({ results: [], ambiguousIds: habitIds })
  })

  it('shows the singular undo toast for one deleted habit', async () => {
    const habitIds = ids(1)
    server.handleWrite = respondWith()
    const { result } = mountRoots(habitIds)
    await act(async () => { await result.current.mutateAsync(habitIds) })
    await settle(client)
    expect(toasts).toEqual(['undo.habitsDeleted({"count":1})'])
    expect(screen.getByRole('button', { name: 'undo.action' })).toBeTruthy()
  })

  it('stops the second request after account replacement and returns the completed writes', async () => {
    const habitIds = ids(101)
    let finish!: () => void
    server.handleWrite = (req) => req.path === API.habits.bulk
      ? new Promise<Response>((resolve) => { finish = () => resolve(respondWith()(req) as Response) })
      : undefined
    const { result } = mountRoots(habitIds)
    let pending!: ReturnType<typeof result.current.mutateAsync>
    act(() => { pending = result.current.mutateAsync(habitIds) })
    await waitFor(() => expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(1))
    act(() => { useAuthStore.getState().setAuth({ userId: 'account-b', name: 'B', email: 'b@example.com' }) })
    let outcome!: Awaited<typeof pending>
    await act(async () => { finish(); outcome = await pending })
    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(1)
    expect(outcome.results.map((entry) => entry.habitId)).toEqual(habitIds.slice(0, 100))
  })
})

describe('bulk delete cache effects', () => {
  it('invalidates the cached month retrospective and the profile after a bulk delete', async () => {
    const habitIds = ids(1)
    server.handleWrite = respondWith()
    const { result } = mountRoots(habitIds)
    const retrospectiveKey = habitKeys.retrospective('month')
    client.setQueryDefaults(retrospectiveKey, { staleTime: 5 * 60_000 })
    client.setQueryData(retrospectiveKey, { period: 'month', metrics: createMockRetrospectiveMetrics({ periodDays: 30 }), narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false })
    client.setQueryData(profileKeys.detail(), createMockProfile({ lastCompletionDate: '2026-08-20' }))
    expect(client.getQueryState(retrospectiveKey)?.isInvalidated).toBe(false)
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(false)
    await act(async () => { await result.current.mutateAsync(habitIds) })
    expect(client.getQueryState(retrospectiveKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(profileKeys.detail())?.isInvalidated).toBe(true)
  })

  it('does not request a deleted habit after a selection delete', async () => {
    const habitId = uuid(1)
    server.handleWrite = respondWith()
    const detail = { ...createMockHabitScheduleItem({ id: habitId }), children: [] }
    const metrics = { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }
    const cached = [
      [habitKeys.detail(habitId), detail], [habitKeys.fullDetail(habitId), { habit: detail, metrics, logs: [] }],
      [habitKeys.logs(habitId), []], [habitKeys.metrics(habitId), metrics],
    ] as const
    client = createQueryClient()
    for (const [key, value] of cached) client.setQueryData(key, value)
    client.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), [createMockHabitScheduleItem({ id: habitId })])
    const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children, React.createElement(AppToastHost))
    const { result, rerender } = renderHook(() => ({ detailQuery: useHabitDetail(habitId), selection: useBulkDeleteHabits() }), { wrapper })
    await act(async () => { await result.current.selection.mutateAsync([habitId]) })
    rerender()
    await act(async () => { await client.invalidateQueries({ queryKey: habitKeys.all }) })
    await act(async () => { await result.current.detailQuery.refetch() })
    expect(requests.filter((req) => req.method === 'GET' && req.path.includes(habitId))).toEqual([])
    for (const [key] of cached) expect(client.getQueryData(key)).toBeUndefined()
    expect(client.getQueryData(habitKeys.list({}))).toEqual([])
    expect(toasts).toEqual(['undo.habitsDeleted({"count":1})'])
  })
})
