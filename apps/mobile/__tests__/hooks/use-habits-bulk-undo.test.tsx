import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, tagKeys } from '@orbit/shared/query'
import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'

const harness = installHabitHookHarness()

const bulkRoute = `DELETE ${API.habits.bulk}`
const restoreRoute = `POST ${API.habits.bulkRestore}`
const listIds = () => (harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})) ?? []).map((habit) => habit.id)
const deleteResults = (outcomes: Record<string, 'Success' | 'Failed'>) => Response.json({
  results: Object.entries(outcomes).map(([habitId, status], index) => ({ index, status, habitId, error: status === 'Failed' ? 'Delete failed' : null })),
})
const restoreResults = (habitIds: string[], goneIds: string[] = []) => Response.json({
  results: habitIds.map((habitId, index) => goneIds.includes(habitId)
    ? { index, status: 'Failed', habitId, error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }
    : { index, status: 'Success', habitId }),
})
const sentTo = (route: string) => harness.requests.filter((request) => `${request.method} ${request.path}` === route)
const undoToast = () => useAppToastStore.getState().currentToast?.toast

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function serveReplayPrecheckDetails(habitIds: string[]) {
  for (const id of habitIds) harness.setRoute(`GET ${API.habits.get(id)}`, () => Response.json({ ...makeEnrichedHabitDetail(), id, children: [] }))
}

const parentWithChild = () => makeHabit({ id: 'parent', hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'child' })] })

describe('mobile habit hooks bulk delete Undo and lost replay response', () => {
  it('offers Undo for successful bulk deletes and restores only those habits', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' }), makeHabit({ id: 'habit-3' })], 3)
    harness.setRoute(bulkRoute, () => deleteResults({ 'habit-1': 'Success', 'habit-2': 'Failed', 'habit-3': 'Success' }))
    harness.setRoute(restoreRoute, () => restoreResults(['habit-1', 'habit-3'], ['habit-3']))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['habit-1', 'habit-2', 'habit-3']) })
    expect(listIds()).toEqual(['habit-2'])
    expect(undoToast()).toMatchObject({ message: expect.stringContaining('2'), actionLabel: expect.any(String) })

    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(sentTo(restoreRoute)).toHaveLength(1))
    expect(sentTo(restoreRoute)[0]!.body).toEqual({ habitIds: ['habit-1', 'habit-3'] })
    await vi.waitFor(() => expect(undoToast()?.message).toBe('undo.habitsRestoredPartial:{"restored":1,"gone":1}'))
  })

  it('does not offer Undo when no bulk delete succeeds', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    harness.setRoute(bulkRoute, () => deleteResults({ 'habit-1': 'Failed' }))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['habit-1']) })

    expect(undoToast()).toBeUndefined()
    expect(listIds()).toEqual(['habit-1'])
    expect(sentTo(restoreRoute)).toEqual([])
  })

  it('restores a selected parent once when its child is also selected', async () => {
    seedHabitList([parentWithChild()], 2)
    harness.setRoute(bulkRoute, () => deleteResults({ parent: 'Success', child: 'Success' }))
    harness.setRoute(restoreRoute, () => restoreResults(['parent'], ['parent']))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    await act(async () => { await hook.current.mutateAsync(['parent', 'child']) })
    await act(() => { useAppToastStore.getState().triggerAction() })

    await vi.waitFor(() => expect(sentTo(restoreRoute)).toHaveLength(1))
    expect(sentTo(restoreRoute)[0]!.body).toEqual({ habitIds: ['parent'] })
    await vi.waitFor(() => expect(undoToast()?.message).toBe('undo.restoreFailed'))
  })

  it('cancels a queued offline bulk delete before Undo restores locally', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    setOnline(false)
    const hook = await harness.renderHook(() => useBulkDeleteHabits())

    let result!: Awaited<ReturnType<typeof hook.current.mutateAsync>>
    await act(async () => { result = await hook.current.mutateAsync(['habit-1']) })
    expect(getAll()).toEqual([expect.objectContaining({ type: 'bulkDeleteHabits' })])
    expect(result).toMatchObject({ queuedDeletes: [{ habitId: 'habit-1', mutationId: getAll()[0]!.id }] })
    expect(listIds()).toEqual([])

    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(getAll()).toEqual([]))
    expect(listIds()).toEqual(['habit-1'])
    expect(harness.requests).toEqual([])
  })

  it('reconciles a failed queued bulk delete and restores the cached list offline', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    setOnline(false)
    serveReplayPrecheckDetails(['habit-1'])
    harness.setRoute(bulkRoute, () => Response.json({ error: 'Delete failed' }, { status: 500 }))
    harness.setRoute(restoreRoute, () => restoreResults(['habit-1'], ['habit-1']))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())
    await act(async () => { await hook.current.mutateAsync(['habit-1']) })
    expect(listIds()).toEqual([])

    setOnline(true)
    await act(async () => { await flushQueuedMutations() })
    expect(sentTo(bulkRoute)).toHaveLength(1)
    expect(getAll()).toEqual([expect.objectContaining({ type: 'bulkDeleteHabits', retries: 1 })])
    expect(listIds()).toEqual([])

    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(listIds()).toEqual(['habit-1']))
    await vi.waitFor(() => expect(sentTo(restoreRoute)).toHaveLength(1))
    expect(sentTo(restoreRoute)[0]!.body).toEqual({ habitIds: ['habit-1'] })
    expect(getAll()).toEqual([])
    await vi.waitFor(() => expect(undoToast()?.message).toBe('undo.restoreFailed'))
  })

  it('restores on the server only after the queued bulk delete that Undo interrupts has replayed', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })], 2)
    setOnline(false)
    serveReplayPrecheckDetails(['habit-1', 'habit-2'])
    const replay = createGate()
    harness.setRoute(bulkRoute, () => replay.promise.then(() => deleteResults({ 'habit-1': 'Success', 'habit-2': 'Success' })))
    harness.setRoute(restoreRoute, () => restoreResults(['habit-1', 'habit-2'], ['habit-2']))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())
    await act(async () => { await hook.current.mutateAsync(['habit-1', 'habit-2']) })

    setOnline(true)
    let flush!: Promise<unknown>
    await act(() => { flush = flushQueuedMutations() })
    await vi.waitFor(() => expect(sentTo(bulkRoute)).toHaveLength(1))
    await act(() => { useAppToastStore.getState().triggerAction() })
    expect(sentTo(restoreRoute)).toEqual([])

    await act(async () => { replay.release(); await flush })
    await vi.waitFor(() => expect(sentTo(restoreRoute)).toHaveLength(1))
    expect(sentTo(restoreRoute)[0]!.body).toEqual({ habitIds: ['habit-1', 'habit-2'] })
    await vi.waitFor(() => expect(undoToast()?.message).toBe('undo.habitsRestoredPartial:{"restored":1,"gone":1}'))
  })

  it.each(['success', 'not-found'] as const)(
    'reconciles a dropped bulk delete after the final replay response is lost and restore returns %s',
    async (restoreOutcome) => {
      seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })], 2)
      setOnline(false)
      const finalAttempt = createGate()
      serveReplayPrecheckDetails(['habit-1', 'habit-2'])
      harness.setRoute(bulkRoute, () => sentTo(bulkRoute).length < 3
        ? Promise.reject(new TypeError('Network request failed'))
        : finalAttempt.promise.then(() => { throw new TypeError('Network request failed') }))
      harness.setRoute(restoreRoute, () => Response.json({
        results: ['habit-1', 'habit-2'].map((habitId, index) => restoreOutcome === 'not-found'
          ? { index, status: 'Failed', habitId, error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }
          : { index, status: 'Success', habitId }),
      }))
      const hook = await harness.renderHook(() => useBulkDeleteHabits())
      await act(async () => { await hook.current.mutateAsync(['habit-1', 'habit-2']) })
      expect(listIds()).toEqual([])

      setOnline(true)
      for (const retries of [1, 2]) {
        await act(async () => { await flushQueuedMutations() })
        expect(sentTo(bulkRoute)).toHaveLength(retries)
        expect(getAll()).toEqual([expect.objectContaining({ type: 'bulkDeleteHabits', retries })])
      }
      let finalFlush!: Promise<unknown>
      await act(() => { finalFlush = flushQueuedMutations() })
      await vi.waitFor(() => expect(sentTo(bulkRoute)).toHaveLength(3))
      expect(getAll()).toEqual([expect.objectContaining({ type: 'bulkDeleteHabits', status: 'syncing' })])
      expect(useOfflineSyncStore.getState().drops).toEqual([])

      await act(() => { useAppToastStore.getState().triggerAction() })
      expect(sentTo(restoreRoute)).toEqual([])
      expect(listIds()).toEqual([])

      await act(async () => { finalAttempt.release(); await finalFlush })
      await vi.waitFor(() => expect(sentTo(restoreRoute)).toHaveLength(1))
      expect(sentTo(restoreRoute)[0]!.body).toEqual({ habitIds: ['habit-1', 'habit-2'] })
      expect(getAll()).toEqual([])
      expect(useOfflineSyncStore.getState().drops).toEqual([])
      expect(listIds()).toEqual(['habit-1', 'habit-2'])
      await vi.waitFor(() => expect(undoToast()?.message ?? null).toEqual(restoreOutcome === 'success' ? expect.stringContaining('2') : null))
    })
})
