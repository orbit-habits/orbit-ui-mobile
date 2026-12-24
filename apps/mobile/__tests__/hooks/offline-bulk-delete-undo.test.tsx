import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { QueryClientProvider } from '@tanstack/react-query'
import { habitKeys } from '@orbit/shared/query'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { habitDetailSchema, type HabitScheduleItem } from '@orbit/shared/types/habit'
import { testI18n } from '@/__tests__/support/i18n'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkRestoreHabits } from '@/hooks/use-bulk-restore-habits'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { __setOrbitWidgetModuleForTests } from '@/lib/orbit-widget'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { startOfflineReplayHarness, type OfflineReplayHarness } from '../support/offline-replay-harness'

vi.unmock('react-i18next')
vi.mock('expo-sqlite', async () => (await import('../support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('../support/offline-replay-harness')).asyncStorageBoundary)
vi.mock('@react-native-community/netinfo', async () => (await import('../support/offline-replay-harness')).netInfoBoundary)
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID }))

const fetchMock = vi.fn<typeof fetch>()
let harness: OfflineReplayHarness
let mutation: ReturnType<typeof useBulkDeleteHabits>
let renderer: ReactTestRenderer
const habitIds = ['habit-1', 'habit-2']
const setOnline = (value: boolean) => harness.setOnline(value)
const bodyText = (init?: RequestInit | null) => (typeof init?.body === 'string' ? init.body : '')
const requestUrl = (input: Parameters<typeof fetch>[0]) => (input instanceof Request ? input.url : input.toString())

function BulkDeleteOwner() {
  mutation = useBulkDeleteHabits()
  return null
}

function render(children: React.ReactNode) {
  return act(() => {
    renderer = create(
      <QueryClientProvider client={harness.queryClient}><I18nextProvider i18n={testI18n}>{children}</I18nextProvider></QueryClientProvider>,
    )
  })
}

async function mount(habits = habitIds.map((id) => createMockHabitScheduleItem({ id }))) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  await render(<BulkDeleteOwner />)
}

function cachedIds() {
  return harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.map((habit) => habit.id)
}

async function deleteSelected(ids = [...habitIds]) {
  let outcome: Awaited<ReturnType<typeof mutation.mutateAsync>> | undefined
  await act(async () => { outcome = await mutation.mutateAsync(ids) })
  return outcome!
}

function serveDeletes(serverHabits: Set<string>) {
  const deletions = new Map<string, number>()
  fetchMock.mockImplementation((input, options) => {
    const url = input instanceof Request ? input.url : input.toString()
    const habitId = url.split('/').at(-1)!
    if (options?.method === 'GET') {
      return Promise.resolve(serverHabits.has(habitId)
        ? Response.json(habitDetailSchema.parse(createMockHabitScheduleItem({ id: habitId })))
        : Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
    }
    expect(options?.method).toBe('DELETE')
    expect(habitId).toBe('bulk')
    const { habitIds: sent } = JSON.parse(bodyText(options)) as { habitIds: string[] }
    const results = sent.map((id, index) => {
      const found = serverHabits.delete(id)
      if (found) deletions.set(id, (deletions.get(id) ?? 0) + 1)
      return { index, habitId: id, status: found ? 'Success' : 'Failed', error: found ? null : 'Habit not found.' }
    })
    return Promise.resolve(Response.json({ results }))
  })
  return deletions
}

beforeEach(async () => {
  vi.useFakeTimers()
  __setOrbitWidgetModuleForTests({ saveToken: async () => {}, clearToken: async () => {}, syncTheme: async () => {}, syncWidgetData: async () => {} })
  harness = await startOfflineReplayHarness()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  useAppToastStore.setState({ currentToast: null, queue: [] })
  fetchMock.mockReset()
})

afterEach(async () => {
  await act(() => renderer.update(<></>))
  await harness.dispose()
  vi.useRealTimers()
})

const toastItems = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].filter((item) => item !== null)
}
const toastMessages = () => toastItems().map((item) => item.toast.message)
const errorMessages = () => toastItems().filter((item) => item.presentation === 'error').map((item) => item.toast.message)
const performUndo = (advanceMs = 0) => act(async () => {
  useAppToastStore.getState().triggerAction()
  await vi.advanceTimersByTimeAsync(advanceMs)
})

describe('bulk delete and undo of 80 habits on Android', () => {
  const eighty = Array.from({ length: 80 }, (_, index) => `habit-${index + 1}`)
  const eightyHabits = () => eighty.map((id) => createMockHabitScheduleItem({ id }))
  const bulkCalls = (method: string) => fetchMock.mock.calls.filter(([url, options]) =>
    options?.method === method && String(url instanceof Request ? url.url : url).includes('/bulk'))
  const serveBulk = (failedIds: string[] = [], missingOnRestore: string[] = []) => fetchMock.mockImplementation((input, options) => {
    const url = String(input instanceof Request ? input.url : input)
    const { habitIds } = JSON.parse(bodyText(options) || '{"habitIds":[]}') as { habitIds: string[] }
    const restoring = url.endsWith('/bulk/restore')
    const failed = restoring ? missingOnRestore : failedIds
    return Promise.resolve(Response.json({ results: habitIds.map((habitId, index) => ({
      index, habitId, status: failed.includes(habitId) ? 'Failed' : 'Success',
      error: failed.includes(habitId) ? 'Habit not found.' : null,
      ...(restoring && failed.includes(habitId) ? { errorCode: 'HABIT_NOT_FOUND' } : {}),
    })) }))
  })

  it('sends one DELETE request and one toast online, and one restore request with one toast on undo', async () => {
    setOnline(true)
    serveBulk()
    await mount(eightyHabits())
    const outcome = await deleteSelected(eighty)
    expect(outcome.results).toHaveLength(80)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(bulkCalls('DELETE')).toHaveLength(1)
    expect(JSON.parse(bodyText(bulkCalls('DELETE')[0]![1]))).toEqual({ habitIds: eighty })
    expect(cachedIds()).toEqual([])
    expect(toastMessages()).toEqual(['80 habits deleted'])

    await performUndo()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(bulkCalls('POST')).toHaveLength(1)
    expect(requestUrl(bulkCalls('POST')[0]![0])).toContain(API.habits.bulkRestore)
    expect(JSON.parse(bodyText(bulkCalls('POST')[0]![1]))).toEqual({ habitIds: eighty })
    expect(toastMessages()).toEqual(['80 habits restored'])
  })

  it('queues one restore mutation for the undo of 80 habits offline, and replays it with one request', async () => {
    setOnline(true)
    serveBulk()
    await mount(eightyHabits())
    await deleteSelected(eighty)
    fetchMock.mockClear()
    setOnline(false)
    await performUndo()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getAll().map((item) => [item.type, item.endpoint])).toEqual([['bulkRestoreHabits', API.habits.bulkRestore]])
    expect(getAll()[0]!.payload).toEqual({ habitIds: eighty })
    expect(toastMessages()).toEqual(['80 habits restored'])

    serveBulk()
    setOnline(true)
    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 })
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(JSON.parse(bodyText(bulkCalls('POST')[0]![1]))).toEqual({ habitIds: eighty })
  })

  it('queues one delete mutation offline for 80 habits, and replays it with one DELETE after the reads', async () => {
    await mount(eightyHabits())
    await deleteSelected(eighty)
    expect(getAll().map((item) => [item.type, item.endpoint])).toEqual([['bulkDeleteHabits', API.habits.bulk]])
    expect((getAll()[0]!.payload as { habitIds: string[] }).habitIds).toEqual(eighty)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(toastMessages()).toEqual(['80 habits deleted'])
    const serverHabits = new Set(eighty)
    const deletions = serveDeletes(serverHabits)
    setOnline(true)
    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, failed: 0, remaining: 0 })
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'DELETE')).toHaveLength(1)
    expect(deletions.size).toBe(80)
    expect(serverHabits.size).toBe(0)
  })

  it('keeps one failed habit among 80 in the list, and counts the other 79', async () => {
    setOnline(true)
    serveBulk(['habit-42'])
    await mount(eightyHabits())
    const outcome = await deleteSelected(eighty)
    expect(bulkCalls('DELETE')).toHaveLength(1)
    expect(outcome.results.filter((item) => item.status === 'Failed').map((item) => item.habitId)).toEqual(['habit-42'])
    expect(cachedIds()).toEqual(['habit-42'])
    expect(toastMessages()).toEqual(['79 habits deleted'])
  })

  it('reports one gone habit among 80 in the single undo toast', async () => {
    setOnline(true)
    serveBulk()
    await mount(eightyHabits())
    await deleteSelected(eighty)
    fetchMock.mockClear()
    serveBulk([], ['habit-7'])
    await performUndo()
    expect(bulkCalls('POST')).toHaveLength(1)
    expect(toastMessages()).toEqual(['79 habits restored, 1 was already gone'])
  })

  it('reports an undo where every habit is gone as one error', async () => {
    setOnline(true)
    serveBulk()
    await mount(eightyHabits().slice(0, 2))
    await deleteSelected(eighty.slice(0, 2))
    serveBulk([], eighty.slice(0, 2))
    await performUndo()
    expect(toastMessages()).toEqual(["Couldn't restore. Try again."])
    expect(errorMessages()).toEqual(["Couldn't restore. Try again."])
  })

  it('sends the replayed bulk delete without a habit that gained sub-habits, and reports that habit as refused', async () => {
    await mount()
    await deleteSelected()
    expect(getAll()).toHaveLength(1)
    const refused = createMockHabitScheduleItem({ id: habitIds[0], children: [createMockHabitScheduleChild()], hasSubHabits: true })
    fetchMock.mockImplementation((input, options) => {
      const url = String(input instanceof Request ? input.url : input)
      if (options?.method === 'GET') {
        return Promise.resolve(Response.json(habitDetailSchema.parse(url.endsWith(habitIds[0]!) ? refused : createMockHabitScheduleItem({ id: url.split('/').at(-1) }))))
      }
      const { habitIds: sent } = JSON.parse(bodyText(options)) as { habitIds: string[] }
      return Promise.resolve(Response.json({ results: sent.map((habitId, index) => ({ index, habitId, status: 'Success', error: null })) }))
    })
    setOnline(true)
    expect(await flushQueuedMutations()).toMatchObject({ succeeded: 1, failed: 1, remaining: 0 })
    const deletes = fetchMock.mock.calls.filter(([, options]) => options?.method === 'DELETE')
    expect(deletes).toHaveLength(1)
    expect(JSON.parse(bodyText(deletes[0]![1]))).toEqual({ habitIds: [habitIds[1]] })
    expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
    expect(useOfflineSyncStore.getState().drops[0]).toMatchObject({ type: 'deleteHabit', lastError: expect.stringContaining('sub-habits') })
    expect(getAll()).toEqual([])
  })

  it('leaves a habit that the replay refused out of the undo restore request and out of its counts', async () => {
    await mount()
    await deleteSelected()
    const refused = createMockHabitScheduleItem({ id: habitIds[0], children: [createMockHabitScheduleChild()], hasSubHabits: true })
    fetchMock.mockImplementation((input, options) => {
      const url = String(input instanceof Request ? input.url : input)
      if (options?.method === 'GET') {
        return Promise.resolve(Response.json(habitDetailSchema.parse(url.endsWith(habitIds[0]!) ? refused : createMockHabitScheduleItem({ id: url.split('/').at(-1) }))))
      }
      if (options?.method === 'DELETE') {
        return new Promise((resolve) => setTimeout(() => {
          const { habitIds: sent } = JSON.parse(bodyText(options)) as { habitIds: string[] }
          resolve(Response.json({ results: sent.map((habitId, index) => ({ index, habitId, status: 'Success', error: null })) }))
        }, 1000))
      }
      const { habitIds: sent } = JSON.parse(bodyText(options)) as { habitIds: string[] }
      return Promise.resolve(Response.json({ results: sent.map((habitId, index) => (
        habitId === habitIds[0]
          ? { index, habitId, status: 'Failed', error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }
          : { index, habitId, status: 'Success', error: null }
      )) }))
    })
    setOnline(true)
    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(getAll()[0]?.status).toBe('syncing'))
    await performUndo(1000)
    await act(async () => { await flush })
    expect(useOfflineSyncStore.getState().drops).toHaveLength(1)
    const restores = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')
    expect(restores).toHaveLength(1)
    expect(JSON.parse(bodyText(restores[0]![1]))).toEqual({ habitIds: [habitIds[1]] })
    expect(toastMessages()).toEqual(['1 habit restored'])
  })

  it('settles the habit of a bulk delete that the queue dropped, when the undo restore finds it gone', async () => {
    await mount()
    await deleteSelected()
    const queuedId = getAll()[0]!.id
    fetchMock.mockImplementation((input, options) => {
      const url = String(input instanceof Request ? input.url : input)
      if (options?.method === 'GET') return Promise.resolve(Response.json(habitDetailSchema.parse(createMockHabitScheduleItem({ id: url.split('/').at(-1) }))))
      if (options?.method === 'DELETE') {
        return new Promise((resolve) => setTimeout(() => resolve(Response.json({ error: 'Rejected.', errorCode: 'VALIDATION_FAILED' }, { status: 400 })), 1000))
      }
      const { habitIds: sent } = JSON.parse(bodyText(options)) as { habitIds: string[] }
      return Promise.resolve(Response.json({ results: sent.map((habitId, index) => (
        habitId === habitIds[0]
          ? { index, habitId, status: 'Failed', error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }
          : { index, habitId, status: 'Success', error: null }
      )) }))
    })
    setOnline(true)
    const flush = flushQueuedMutations()
    await vi.waitFor(() => expect(getAll()[0]?.status).toBe('syncing'))
    await performUndo(1000)
    await act(async () => { await flush })
    expect(getAll().map((item) => item.id)).not.toContain(queuedId)
    const restores = fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')
    expect(restores).toHaveLength(1)
    expect(JSON.parse(bodyText(restores[0]![1]))).toEqual({ habitIds })
    expect(toastMessages()).toEqual(['1 habit restored'])
  })

  it('settles a habit that the server already removed after a dropped delete, with no gone count', async () => {
    setOnline(true)
    let restore!: ReturnType<typeof useBulkRestoreHabits>
    function RestoreOwner() { restore = useBulkRestoreHabits(); return null }
    await render(<RestoreOwner />)
    serveBulk([], ['habit-1'])
    await act(async () => { await restore.mutateAsync({ habitIds: ['habit-1', 'habit-2'], reconcileNotFoundIds: ['habit-1'] }) })
    expect(bulkCalls('POST')).toHaveLength(1)
    expect(toastMessages()).toEqual(['1 habit restored'])
    void act(() => useAppToastStore.getState().dismissAllToasts())
    await act(async () => { await restore.mutateAsync({ habitIds: ['habit-1', 'habit-2'] }) })
    expect(toastMessages()).toEqual(['1 habit restored, 1 was already gone'])
  })
})
