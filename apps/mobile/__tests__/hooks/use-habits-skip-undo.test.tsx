import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { goalKeys, habitKeys, tagKeys } from '@orbit/shared/query'
import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { useReorderHabits } from '@/hooks/use-reorder-habits'
import { useSkipHabit } from '@/hooks/use-habit-logging'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAppToastStore } from '@/stores/app-toast-store'

const harness = installHabitHookHarness()

const listKey = habitKeys.list({})
const habitList = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(listKey) ?? []
const habitCount = () => harness.queryClient.getQueryData<number>(habitKeys.count())
const undoRequests = () => harness.requests.filter((request) => request.path.endsWith('/undo'))
const toasts = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].filter((item) => item !== null)
}

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(listKey, habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function makeFlexibleHabit(dates: string[]) {
  return makeHabit({
    isFlexible: true, flexibleTarget: dates.length, flexibleCompleted: 0,
    dueDate: dates[0], scheduledDates: dates,
    instances: dates.map((date) => ({ date, status: 'Pending', logId: null })),
  })
}

describe('mobile habit hooks skip undo, account guards and single-habit optimism', () => {
  it('reconciles a dropped skip through the undo endpoint', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })])
    setOnline(false)
    const hook = await harness.renderHook(() => useSkipHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1' }) })
    expect(getAll()).toEqual([expect.objectContaining({ type: 'skipHabit', status: 'pending' })])

    setOnline(true)
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => skipGate.promise.then(() => Response.json({ error: 'Gone' }, { status: 404 })))
    harness.setRoute(`POST ${API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111')}`, () => new Response(null, { status: 204 }))
    let flush!: Promise<unknown>
    await act(() => { flush = flushQueuedMutations() })
    await vi.waitFor(() => expect(getAll()).toEqual([expect.objectContaining({ status: 'syncing' })]))

    await act(() => { useAppToastStore.getState().triggerAction() })
    expect(undoRequests()).toEqual([])
    await act(async () => { skipGate.release(); await flush })
    await vi.waitFor(() => expect(undoRequests()).toEqual([expect.objectContaining({ method: 'POST', path: API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111') })]))
    expect(getAll()).toEqual([])
  })

  it.each([false, true])('undoes two offline occurrences through their toast actions after a refetch removes the row %s', async (removed) => {
    const dates = ['2026-09-12', '2026-09-13']
    seedHabitList([makeFlexibleHabit(dates)])
    setOnline(false)
    const hook = await harness.renderHook(() => useSkipHabit())
    const toastIds: number[] = []
    for (const date of dates) {
      await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date }) })
      toastIds.push(toasts().at(-1)!.id)
    }
    expect(getAll().map((mutation) => mutation.type)).toEqual(['skipHabit', 'skipHabit'])
    expect(habitList()[0]?.scheduledDates).toEqual([])
    if (removed) harness.queryClient.setQueryData(listKey, [])

    for (const [index, id] of toastIds.entries()) {
      await act(() => { useAppToastStore.getState().triggerAction(id) })
      await vi.waitFor(() => expect(habitList()[0]?.scheduledDates).toEqual(dates.slice(0, index + 1)))
      expect(habitList()[0]?.flexibleTarget).toBe(index + 1)
    }
    expect(getAll()).toEqual([])
    expect(harness.requests).toEqual([])
  })

  it('undoes a flexible skip on a refetched row while preserving a later log', async () => {
    const date = '2026-09-12'
    seedHabitList([makeFlexibleHabit([date, '2026-09-13'])])
    setOnline(false)
    const hook = await harness.renderHook(() => useSkipHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date }) })
    const skipped = habitList()[0]!
    harness.queryClient.setQueryData(listKey, [{ ...skipped, flexibleCompleted: 1, isLoggedInRange: true }])

    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(getAll()).toEqual([]))
    await vi.waitFor(() => expect(habitList()[0]).toMatchObject({ flexibleTarget: 2, flexibleCompleted: 1, isLoggedInRange: true }))
  })

  it('keeps an authoritative flexible target when a restored-state refetch finishes before Undo', async () => {
    const date = '2026-09-12'
    const row = makeFlexibleHabit([date, '2026-09-13'])
    seedHabitList([row])
    const undoGate = createGate()
    const undoPath = API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111')
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => new Response(null, { status: 204 }))
    harness.setRoute(`POST ${undoPath}`, () => undoGate.promise.then(() => new Response(null, { status: 204 })))
    const hook = await harness.renderHook(() => useSkipHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date }) })
    expect(habitList()[0]).toMatchObject({ flexibleTarget: 1, scheduledDates: ['2026-09-13'] })
    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(undoRequests()).toHaveLength(1))

    const refreshed = { ...row, flexibleCompleted: 1, isLoggedInRange: true }
    await harness.queryClient.fetchQuery({ queryKey: listKey, queryFn: () => Promise.resolve([refreshed]) })
    expect(habitList()).toEqual([refreshed])
    await act(() => { undoGate.release() })
    await vi.waitFor(() => expect(harness.queryClient.isMutating()).toBe(0))
    expect(habitList()).toEqual([refreshed])
  })

  it('keeps an actionable undo after restoration fails', async () => {
    const undoPath = API.habits.undoSkip('habit-1', '11111111-1111-4111-8111-111111111111')
    seedHabitList([makeHabit({ id: 'habit-1' })])
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => new Response(null, { status: 204 }))
    harness.setRoute(`POST ${undoPath}`, () => Response.json({ error: 'Restore failed' }, { status: 400 }))
    const hook = await harness.renderHook(() => useSkipHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1' }) })

    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.restoreFailed', actionLabel: 'undo.action' }))
    expect(undoRequests()).toHaveLength(1)

    harness.setRoute(`POST ${undoPath}`, () => new Response(null, { status: 204 }))
    await act(() => { useAppToastStore.getState().triggerAction() })
    await vi.waitFor(() => expect(undoRequests()).toHaveLength(2))
    await vi.waitFor(() => expect(harness.queryClient.isMutating()).toBe(0))
    expect(toasts()).toEqual([])
  })

  it('stops undo when the account changes while cancellation is pending', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })])
    setOnline(false)
    const hook = await harness.renderHook(() => useSkipHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1' }) })

    setOnline(true)
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => skipGate.promise.then(() => new Response(null, { status: 204 })))
    let flush!: Promise<unknown>
    await act(() => { flush = flushQueuedMutations() })
    await vi.waitFor(() => expect(getAll()).toEqual([expect.objectContaining({ status: 'syncing' })]))
    await act(() => { useAppToastStore.getState().triggerAction() })

    advanceAccountGeneration()
    const newAccountRows = [makeHabit({ id: 'new-account', title: 'New account' })]
    harness.queryClient.setQueryData(listKey, newAccountRows)
    await act(async () => { skipGate.release(); await flush })
    await vi.waitFor(() => expect(harness.queryClient.isMutating()).toBe(0))

    expect(undoRequests()).toEqual([])
    expect(getAll()).toEqual([])
    expect(toasts()).toEqual([])
    expect(habitList()).toEqual(newAccountRows)
  })

  it('ignores a skip completion from a previous account generation', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })])
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => skipGate.promise.then(() => new Response(null, { status: 204 })))
    const hook = await harness.renderHook(() => useSkipHabit())
    let pending!: Promise<unknown>
    await act(() => { pending = expect(hook.current.mutateAsync({ habitId: 'habit-1' })).rejects.toThrow('Account changed') })
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))

    advanceAccountGeneration()
    seedHabitList([makeHabit({ id: 'new-account', title: 'New account' })])
    await act(async () => { skipGate.release(); await pending })

    expect(toasts()).toEqual([])
    expect(harness.queryClient.getQueryState(listKey)?.isInvalidated).toBe(false)
    expect(habitList().map((habit) => habit.id)).toEqual(['new-account'])
  })

  it('patches a habit optimistically, invalidates its detail online, and restores it on failure', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', title: 'Exercise' })])
    const detailKey = habitKeys.detail('habit-1')
    harness.queryClient.setQueryData(detailKey, { ...makeEnrichedHabitDetail(), id: 'habit-1', title: 'Exercise' })
    const updateGate = createGate()
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => updateGate.promise.then(() => Response.json({ error: 'Update failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useUpdateHabit())

    let failed!: Promise<unknown>
    await act(() => { failed = expect(hook.current.mutateAsync({ habitId: 'habit-1', data: { title: 'Run 5k', isBadHabit: false } })).rejects.toThrow('Update failed') })
    await vi.waitFor(() => expect(habitList()[0]?.title).toBe('Run 5k'))
    await act(async () => { updateGate.release(); await failed })
    expect(habitList()[0]?.title).toBe('Exercise')

    harness.queryClient.setQueryData(detailKey, { ...makeEnrichedHabitDetail(), id: 'habit-1', title: 'Exercise' })
    expect(harness.queryClient.getQueryState(detailKey)?.isInvalidated).toBe(false)
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', data: { title: 'Run 5k', isBadHabit: false } }) })
    expect(habitList()[0]?.title).toBe('Run 5k')
    expect(harness.queryClient.getQueryState(detailKey)?.isInvalidated).toBe(true)
  })

  it('reorders habit positions optimistically and restores them on failure', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', position: 0 }), makeHabit({ id: 'habit-2', position: 1 })])
    const reorderGate = createGate()
    harness.setRoute(`PUT ${API.habits.reorder}`, () => reorderGate.promise.then(() => Response.json({ error: 'Reorder failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useReorderHabits())
    const byId = (id: string) => habitList().find((habit) => habit.id === id)

    let pending!: Promise<unknown>
    await act(() => {
      pending = expect(hook.current.mutateAsync({ positions: [{ habitId: 'habit-1', position: 1 }, { habitId: 'habit-2', position: 0 }] })).rejects.toThrow('Reorder failed')
    })
    await vi.waitFor(() => expect(byId('habit-1')?.position).toBe(1))
    expect(byId('habit-2')?.position).toBe(0)

    await act(async () => { reorderGate.release(); await pending })
    expect(byId('habit-1')?.position).toBe(0)
    expect(byId('habit-2')?.position).toBe(1)
  })

  it('optimistically deletes a habit, keeps the count, and restores the list on failure', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' }), makeHabit({ id: 'habit-2' })])
    const deleteGate = createGate()
    harness.setRoute(`DELETE ${API.habits.delete('habit-1')}`, () => deleteGate.promise.then(() => Response.json({ error: 'Delete failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useDeleteHabit())

    let pending!: Promise<unknown>
    await act(() => { pending = expect(hook.current.mutateAsync('habit-1')).rejects.toThrow('Delete failed') })
    await vi.waitFor(() => expect(habitList().map((habit) => habit.id)).toEqual(['habit-2']))
    expect(habitCount()).toBe(2)

    await act(async () => { deleteGate.release(); await pending })
    expect(habitList().map((habit) => habit.id)).toEqual(['habit-1', 'habit-2'])
    expect(habitCount()).toBe(2)
  })

  it('removes a queued child from the mounted detail tree and restores it on failure', async () => {
    const child = createMockHabitScheduleChild({ id: 'child-1' })
    seedHabitList([makeHabit({ id: 'parent-1', children: [child] })], 2)
    const detailKey = habitKeys.detail('parent-1')
    harness.queryClient.setQueryData(detailKey, { ...makeEnrichedHabitDetail(), id: 'parent-1', children: [child] })
    const deleteGate = createGate()
    harness.setRoute(`DELETE ${API.habits.delete('child-1')}`, () => deleteGate.promise.then(() => Response.json({ error: 'Delete failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useDeleteHabit())
    const children = () => harness.queryClient.getQueryData<HabitDetail>(detailKey)?.children

    let pending!: Promise<unknown>
    await act(() => { pending = expect(hook.current.mutateAsync('child-1')).rejects.toThrow('Delete failed') })
    await vi.waitFor(() => expect(children()).toEqual([]))

    await act(async () => { deleteGate.release(); await pending })
    expect(children()).toHaveLength(1)
  })

  it('inserts an optimistic duplicate with an incremented count and rolls back on failure', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', title: 'Exercise' })])
    const duplicateGate = createGate()
    harness.setRoute(`POST ${API.habits.duplicate('habit-1')}`, () => duplicateGate.promise.then(() => Response.json({ error: 'Duplicate failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useDuplicateHabit())

    let pending!: Promise<unknown>
    await act(() => { pending = expect(hook.current.mutateAsync('habit-1')).rejects.toThrow('Duplicate failed') })
    await vi.waitFor(() => expect(habitList()).toHaveLength(2))
    expect(habitList().find((habit) => habit.id !== 'habit-1')?.title).toBe('Exercise')
    expect(habitCount()).toBe(2)

    await act(async () => { duplicateGate.release(); await pending })
    expect(habitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(habitCount()).toBe(1)
  })

  it('skips the optimistic duplicate when the source habit is missing from the cache', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })])
    const duplicateGate = createGate()
    harness.setRoute(`POST ${API.habits.duplicate('missing-habit')}`, () => duplicateGate.promise.then(() => new Response(null, { status: 204 })))
    const hook = await harness.renderHook(() => useDuplicateHabit())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync('missing-habit') })
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    expect(habitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(habitCount()).toBe(1)

    await act(async () => { duplicateGate.release(); await pending })
  })

  it('inserts a batch of optimistic habits without predicting the count and rolls back on failure', async () => {
    seedHabitList([makeHabit({ id: 'habit-1', title: 'Exercise' })])
    const bulkGate = createGate()
    harness.setRoute(`POST ${API.habits.bulk}`, () => bulkGate.promise.then(() => Response.json({ error: 'Bulk create failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useBulkCreateHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = expect(hook.current.mutateAsync({ habits: [{ title: 'Read' }, { title: 'Meditate' }] })).rejects.toThrow('Bulk create failed') })
    await vi.waitFor(() => expect(habitList().map((habit) => habit.title)).toEqual(['Exercise', 'Read', 'Meditate']))
    expect(habitCount()).toBe(1)

    await act(async () => { bulkGate.release(); await pending })
    expect(habitList().map((habit) => habit.id)).toEqual(['habit-1'])
    expect(habitCount()).toBe(1)
  })
})
