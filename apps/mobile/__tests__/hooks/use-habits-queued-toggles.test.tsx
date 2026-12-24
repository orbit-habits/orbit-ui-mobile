import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { getTodayHabitList, habitKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { buildChildrenIndex, formatAPIDate, getAllDoneOnDate, normalizeHabits } from '@orbit/shared/utils'
import { createGate, installHabitHookHarness, makeHabit, makeHabitPage, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { useHabits } from '@/hooks/use-habit-queries'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { getAll } from '@/lib/offline-queue'
import { useUIStore } from '@/stores/ui-store'

const harness = installHabitHookHarness()

describe('mobile habit hooks queued toggles and completion celebrations', () => {
  it('gives queued toggles a durable habit and occurrence date key', async () => {
    setOnline(false)
    const hook = await harness.renderHook(() => useLogHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', date: '2026-08-29', intent: 'log' }) })
    expect(harness.requests).toEqual([])
    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit', dedupeKey: 'habit-toggle:habit-1:2026-08-29', payload: { date: '2026-08-29' } })])
  })

  it('uses the pinned day for an undated queued toggle', async () => {
    setOnline(false)
    const hook = await harness.renderHook(() => useLogHabit())
    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })
    expect(harness.requests).toEqual([])
    expect(getAll()).toEqual([expect.objectContaining({ type: 'logHabit', dedupeKey: 'habit-toggle:habit-1:2026-09-12' })])
  })

  it('shows no celebration while a delete runs, and none after the delete fails', async () => {
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    harness.queryClient.setQueryData(key, [makeHabit({ id: 'deleted', dueDate: today }), makeHabit({ id: 'last', dueDate: today })])
    harness.queryClient.setQueryData(countKey, 2)
    const deleteGate = createGate()
    harness.setRoute(`DELETE ${API.habits.delete('deleted')}`, () => deleteGate.promise.then(() => Response.json({ error: 'Delete failed' }, { status: 500 })))
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => ({ deletion: useDeleteHabit(), log: useLogHabit() }))

    let pendingDelete!: Promise<unknown>
    await act(() => { pendingDelete = hook.current.deletion.mutateAsync('deleted') })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData(countKey)).toBe(1))
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)

    await act(async () => { deleteGate.release(); await expect(pendingDelete).rejects.toThrow() })
    expect(harness.queryClient.getQueryData(countKey)).toBe(2)
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('celebrates once after a delete that runs beside the last log succeeds', async () => {
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    harness.queryClient.setQueryData(key, [makeHabit({ id: 'deleted', dueDate: today }), makeHabit({ id: 'last', dueDate: today })])
    harness.queryClient.setQueryData(habitKeys.listTotalCount(filters), 2)
    const deleteGate = createGate()
    harness.setRoute(`DELETE ${API.habits.delete('deleted')}`, () => deleteGate.promise.then(() => new Response(null, { status: 204 })))
    harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage([makeHabit({ id: 'last', dueDate: today, isLoggedInRange: true })], 1)))
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => ({ habits: useHabits(filters, { completeDay: true }), deletion: useDeleteHabit(), log: useLogHabit() }))

    let pendingDelete!: Promise<unknown>
    await act(() => { pendingDelete = hook.current.deletion.mutateAsync('deleted') })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData(habitKeys.listTotalCount(filters))).toBe(1))
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration).toBeNull()

    await act(async () => { deleteGate.release(); await pendingDelete })
    await vi.waitFor(() => expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 }))
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('does not celebrate a logged habit while a recurring skip is pending', async () => {
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    harness.queryClient.setQueryData(key, [makeHabit({ id: 'skipped', dueDate: today }), makeHabit({ id: 'logged', dueDate: today })])
    const skipGate = createGate()
    harness.setRoute(`POST ${API.habits.skip('skipped')}`, () => skipGate.promise.then(() => new Response(null, { status: 204 })))
    harness.setRoute(`POST ${API.habits.log('logged')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }))

    let pendingSkip!: Promise<unknown>
    await act(() => { pendingSkip = hook.current.skip.mutateAsync({ habitId: 'skipped' }) })
    await vi.waitFor(() => expect((harness.queryClient.getQueryData<HabitScheduleItem[]>(key) ?? [])[0]).toHaveProperty('__optimisticSkip', today))
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'logged', intent: 'log' }) })
    const normalized = normalizeHabits(harness.queryClient.getQueryData<HabitScheduleItem[]>(key) ?? [])
    expect(getAllDoneOnDate(normalized, buildChildrenIndex(normalized), today)).toEqual({ allDone: false, count: 1 })
    expect(useUIStore.getState().activeCelebration).toBeNull()
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    await act(async () => { skipGate.release(); await pendingSkip })
  })

  it.each(['online', 'queued'] as const)('celebrates after a %s settled skip from cached Today lists', async (settlement) => {
    const today = formatAPIDate(new Date())
    const completeKey = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    const ordinaryKey = habitKeys.list({ dateFrom: today, dateTo: today })
    const items = [makeHabit({ id: 'skipped', dueDate: today }), makeHabit({ id: 'last', dueDate: today })]
    harness.queryClient.setQueryData(completeKey, items)
    harness.queryClient.setQueryData(ordinaryKey, items)
    harness.setRoute(`POST ${API.habits.skip('skipped')}`, () => new Response(null, { status: 204 }))
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }))

    setOnline(settlement === 'online')
    await act(async () => { await hook.current.skip.mutateAsync({ habitId: 'skipped' }) })
    expect((harness.queryClient.getQueryData<HabitScheduleItem[]>(completeKey) ?? [])[0]).not.toHaveProperty('__optimisticSkip')
    expect((harness.queryClient.getQueryData<HabitScheduleItem[]>(ordinaryKey) ?? [])[0]).not.toHaveProperty('__optimisticSkip')

    setOnline(true)
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 })
  })

  it('keeps a failed skip open before the final log', async () => {
    const today = formatAPIDate(new Date())
    const key = habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true })
    harness.queryClient.setQueryData(key, [makeHabit({ id: 'skipped', dueDate: today }), makeHabit({ id: 'last', dueDate: today })])
    harness.setRoute(`POST ${API.habits.skip('skipped')}`, () => Response.json({ error: 'Skip failed' }, { status: 500 }))
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => ({ skip: useSkipHabit(), log: useLogHabit() }))

    await act(async () => { await expect(hook.current.skip.mutateAsync({ habitId: 'skipped' })).rejects.toThrow() })
    expect((harness.queryClient.getQueryData<HabitScheduleItem[]>(key) ?? [])[0]).not.toHaveProperty('__optimisticSkip')
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration).toBeNull()
  })

  it('keeps a newly duplicated due habit in the complete list until its log', async () => {
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const key = habitKeys.list({ ...filters, completeDay: true })
    const countKey = habitKeys.listTotalCount(filters)
    const loggedOriginal = makeHabit({ id: 'original', dueDate: today, isLoggedInRange: true })
    harness.queryClient.setQueryData(key, [loggedOriginal])
    harness.queryClient.setQueryData(countKey, 1)
    const duplicateGate = createGate()
    let duplicatedLogged = false
    harness.setRoute(`POST ${API.habits.duplicate('original')}`, () => duplicateGate.promise.then(() => new Response(null, { status: 204 })))
    harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage([
      loggedOriginal,
      makeHabit({ id: 'new-due-habit', dueDate: today, isLoggedInRange: duplicatedLogged }),
    ])))
    harness.setRoute(`POST ${API.habits.log('new-due-habit')}`, () => { duplicatedLogged = true; return Response.json(makeLogResponse('log-new')) })
    const hook = await harness.renderHook(() => ({ habits: useHabits(filters, { completeDay: true }), duplicate: useDuplicateHabit(), log: useLogHabit() }))

    let pendingDuplicate!: Promise<unknown>
    await act(() => { pendingDuplicate = hook.current.duplicate.mutateAsync('original') })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData(countKey)).toBe(2))
    expect(getTodayHabitList(harness.queryClient, today)).toHaveLength(2)

    await act(async () => { duplicateGate.release(); await pendingDuplicate })
    await vi.waitFor(() => expect(harness.queryClient.isFetching()).toBe(0))
    expect(useUIStore.getState().activeCelebration).toBeNull()

    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'new-due-habit', intent: 'log' }) })
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('rechecks an incomplete Today list after its refetch settles', async () => {
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    harness.queryClient.setQueryData(habitKeys.list({ ...filters, completeDay: true }), [makeHabit({ id: 'last', dueDate: today })])
    harness.queryClient.setQueryData(habitKeys.listTotalCount(filters), 2)
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage([makeHabit({ id: 'last', dueDate: today, isLoggedInRange: true })], 1)))
    const hook = await harness.renderHook(() => ({ habits: useHabits(filters, { completeDay: true }), log: useLogHabit() }))

    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'last', intent: 'log' }) })
    await vi.waitFor(() => expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 1 }))
    expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
  })

  it('celebrates once after creating and logging a due habit before the create refetch settles', async () => {
    const today = formatAPIDate(new Date())
    const filters = { dateFrom: today, dateTo: today, includeOverdue: true }
    const loggedOriginal = makeHabit({ id: 'original', dueDate: today, isLoggedInRange: true })
    harness.queryClient.setQueryData(habitKeys.list({ ...filters, completeDay: true }), [loggedOriginal])
    harness.queryClient.setQueryData(habitKeys.listTotalCount(filters), 1)
    const createRefetchGate = createGate()
    let listReads = 0
    harness.setRoute(`POST ${API.habits.create}`, () => Response.json({ id: 'created' }))
    harness.setRoute(`POST ${API.habits.log('created')}`, () => Response.json(makeLogResponse('log-created')))
    harness.setRoute(`GET ${API.habits.list}`, async () => {
      listReads += 1
      if (listReads === 1) {
        await createRefetchGate.promise
        return Response.json(makeHabitPage([]))
      }
      return Response.json(makeHabitPage([loggedOriginal, makeHabit({ id: 'created', dueDate: today, isLoggedInRange: true })]))
    })
    const hook = await harness.renderHook(() => ({ habits: useHabits(filters, { completeDay: true }), create: useCreateHabit(), log: useLogHabit() }))

    try {
      await act(async () => { await hook.current.create.mutateAsync({ title: 'Created', dueDate: today }) })
      await vi.waitFor(() => expect(listReads).toBe(1))
      await act(async () => { await hook.current.log.mutateAsync({ habitId: 'created', intent: 'log' }) })
      await vi.waitFor(() => expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 }))
      expect(useUIStore.getState().queuedCelebrations).toHaveLength(0)
    } finally {
      createRefetchGate.release()
    }
  })
})
