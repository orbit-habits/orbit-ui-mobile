import { apiCalls, requests, server, settle, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { API, habitKeys, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { useBulkDeleteHabits } from '@/hooks/use-habits'
import { createQueryClient } from '@/lib/query-client'
import { useAppToastStore } from '@/stores/app-toast-store'

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ids = (count: number) => Array.from({ length: count }, (_, index) => uuid(index + 1))
const item = (index: number, habitId: string, failed = false, errorCode?: string) =>
  ({ index, habitId, status: failed ? 'Failed' : 'Success', error: failed ? 'Habit not found.' : null, ...(errorCode ? { errorCode } : {}) })

let client: QueryClient
const toasts: string[] = []
let unsubscribe: () => void

function mountDelete(habitIds: string[]) {
  client = createQueryClient()
  client.setQueryData<HabitScheduleItem[]>(habitKeys.list({}), habitIds.map((id) => createMockHabitScheduleItem({ id, title: id })))
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children, React.createElement(AppToastHost))
  return renderHook(() => useBulkDeleteHabits(), { wrapper })
}
const cachedIds = () => client.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.map((habit) => habit.id)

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

describe('bulk delete and undo of 80 habits', () => {
  it('sends one DELETE request for 80 habits, shows one toast, and undoes with one restore request and one toast', async () => {
    const habitIds = ids(80)
    server.handleWrite = (req) => req.path === API.habits.bulk
      ? Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id)) })
      : req.path === API.habits.bulkRestore
        ? Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id)) })
        : undefined
    const { result } = mountDelete(habitIds)
    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>
    await act(async () => { outcome = await result.current.mutateAsync(habitIds) })
    await settle(client)

    expect(requests.filter((req) => req.method === 'DELETE').map((req) => req.path)).toEqual([API.habits.bulk])
    expect(apiCalls('DELETE', API.habits.bulk)[0]!.body).toEqual({ habitIds })
    expect(outcome.results).toHaveLength(80)
    expect(cachedIds()).toEqual([])
    expect(toasts).toEqual(['undo.habitsDeleted({"count":80})'])

    await waitForLazyContent()
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'undo.action' })) })
    await waitFor(() => expect(toasts.at(-1)).toBe('undo.habitsRestored({"count":80})'))
    await settle(client)
    expect(requests.filter((req) => req.method === 'POST').map((req) => req.path)).toEqual([API.habits.bulkRestore])
    expect(apiCalls('POST', API.habits.bulkRestore)[0]!.body).toEqual({ habitIds })
    expect(toasts).toEqual(['undo.habitsDeleted({"count":80})', 'undo.habitsRestored({"count":80})'])
  })

  it('keeps the failed habit in the list and counts only the 79 deleted ones', async () => {
    const habitIds = ids(80)
    const failedId = habitIds[41]!
    server.handleWrite = (req) => req.path === API.habits.bulk
      ? Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id, id === failedId)) })
      : undefined
    const { result } = mountDelete(habitIds)
    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>
    await act(async () => { outcome = await result.current.mutateAsync(habitIds) })
    await settle(client)

    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(1)
    expect(outcome.results.filter((entry) => entry.status === 'Failed').map((entry) => entry.habitId)).toEqual([failedId])
    expect(cachedIds()).toEqual([failedId])
    expect(toasts).toEqual(['undo.habitsDeleted({"count":79})'])
  })

  it('reports one gone habit among 80 in the single undo toast', async () => {
    const habitIds = ids(80)
    const goneId = habitIds[7]!
    server.handleWrite = (req) => req.path === API.habits.bulk
      ? Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id)) })
      : Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id, id === goneId, 'HABIT_NOT_FOUND')) })
    const { result } = mountDelete(habitIds)
    await act(async () => { await result.current.mutateAsync(habitIds) })
    await settle(client)
    await waitForLazyContent()
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'undo.action' })) })
    await waitFor(() => expect(toasts.at(-1)).toBe('undo.habitsRestoredPartial({"restored":79,"gone":1})'))
    expect(apiCalls('POST', API.habits.bulkRestore)).toHaveLength(1)
  })

  it('marks every habit of a rejected request as ambiguous and shows no undo toast', async () => {
    const habitIds = ids(3)
    server.handleWrite = () => Response.json({ error: 'rejected' }, { status: 500 })
    const { result } = mountDelete(habitIds)
    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>
    await act(async () => { outcome = await result.current.mutateAsync(habitIds) })
    await settle(client)
    expect(apiCalls('DELETE', API.habits.bulk)).toHaveLength(1)
    expect(outcome).toMatchObject({ results: [], ambiguousIds: habitIds })
    expect(cachedIds()).toEqual(habitIds)
    expect(toasts).toEqual([])
  })

  it('sends a second request only for the habits above the limit of 100', async () => {
    const habitIds = ids(101)
    server.handleWrite = (req) => Response.json({ results: (req.body as { habitIds: string[] }).habitIds.map((id, index) => item(index, id)) })
    const { result } = mountDelete(habitIds)
    let outcome!: Awaited<ReturnType<typeof result.current.mutateAsync>>
    await act(async () => { outcome = await result.current.mutateAsync(habitIds) })
    expect(apiCalls('DELETE', API.habits.bulk).map((req) => (req.body as { habitIds: string[] }).habitIds.length)).toEqual([100, 1])
    expect(outcome.results.map((entry) => entry.index)).toEqual(habitIds.map((_, index) => index))
  })

  it('sends nothing for habits that the cache already holds as deleted', async () => {
    const habitIds = ids(2)
    const { result } = mountDelete(habitIds)
    for (const id of habitIds) client.setQueryData(habitKeys.deleted(id), [id])
    await act(async () => { await result.current.mutateAsync(habitIds) })
    expect(requests.filter((req) => req.method !== 'GET')).toEqual([])
  })
})
