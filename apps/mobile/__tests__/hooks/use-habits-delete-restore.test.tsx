import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { createMockGamificationProfile, createMockGoal, createMockHabitScheduleChild, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys, tagKeys } from '@orbit/shared/query'
import { getModalError } from '@orbit/shared/stores'
import type { GamificationProfile } from '@orbit/shared/types/gamification'
import type { Goal } from '@orbit/shared/types/goal'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { formatAPIDate } from '@orbit/shared/utils'
import { asyncStorageMap, createGate, installHabitHookHarness, makeHabit, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useMoveHabitParent } from '@/hooks/use-move-habit-parent'
import { useRestoreHabit } from '@/hooks/use-restore-habit'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { useUIStore } from '@/stores/ui-store'

const harness = installHabitHookHarness()

const restoreRoute = `POST ${API.habits.restore('habit-1')}`
const habitList = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({})) ?? []
const isInvalidated = (key: readonly unknown[]) => harness.queryClient.getQueryState(key)?.isInvalidated
const toasts = () => {
  const { currentToast, queue } = useAppToastStore.getState()
  return [currentToast, ...queue].filter((item) => item !== null)
}
const requestRoutes = () => harness.requests.map((request) => `${request.method} ${request.path}`)

async function pressUndo() {
  await act(async () => { useAppToastStore.getState().triggerAction(); await Promise.resolve() })
}

function seedHabitList(habits: HabitScheduleItem[], count = habits.length) {
  harness.queryClient.setQueryData(habitKeys.list({}), habits)
  harness.queryClient.setQueryData(habitKeys.count(), count)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function makeDetail(id: string, children: HabitDetail['children'] = []): HabitDetail {
  return { ...makeHabit({ id }), children }
}

describe('mobile habit hooks queued edit, parent move, single delete Undo and restore', () => {
  it('keeps queued inline schedule and text updates in the detail cache', async () => {
    setOnline(false)
    seedHabitList([makeHabit({ id: 'habit-1', title: 'Old title' })], 1)
    harness.queryClient.setQueryData(habitKeys.detail('habit-1'), makeDetail('habit-1'))
    const hook = await harness.renderHook(() => useUpdateHabit())

    let result: Awaited<ReturnType<typeof hook.current.mutateAsync>> | undefined
    await act(async () => {
      result = await hook.current.mutateAsync({
        habitId: 'habit-1',
        data: { title: 'New title', isBadHabit: false, frequencyUnit: 'Week', frequencyQuantity: 2 },
      })
    })

    expect(result).toMatchObject({ queued: true })
    expect(harness.queryClient.getQueryData(habitKeys.detail('habit-1'))).toMatchObject({
      title: 'New title', frequencyUnit: 'Week', frequencyQuantity: 2,
    })
    expect(getAll()).toEqual([expect.objectContaining({ type: 'updateHabit', endpoint: API.habits.update('habit-1') })])
    expect(harness.requests).toEqual([])
  })

  it('keeps queued parent edits optimistic without refetching parent details before replay', async () => {
    setOnline(false)
    const child = createMockHabitScheduleChild({ id: 'habit-1', title: 'Read' })
    const oldParent = makeDetail('old-parent', [child])
    harness.queryClient.setQueryData(habitKeys.detail('old-parent'), oldParent)
    harness.queryClient.setQueryData(habitKeys.detail('offline-habit-parent'), makeDetail('offline-habit-parent'))
    let parentReads = 0
    const observer = new QueryObserver(harness.queryClient, {
      queryKey: habitKeys.detail('old-parent'),
      queryFn: () => { parentReads += 1; return Promise.resolve(oldParent) },
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      const hook = await harness.renderHook(() => useUpdateHabit())
      let result: Awaited<ReturnType<typeof hook.current.mutateAsync>> | undefined
      await act(async () => {
        result = await hook.current.mutateAsync({
          habitId: 'habit-1',
          data: { title: 'Read together', isBadHabit: false, parentId: 'offline-habit-parent' },
        })
      })

      expect(result).toMatchObject({ queued: true })
      expect(parentReads).toBe(0)
      expect(harness.queryClient.getQueryData(habitKeys.detail('old-parent'))).toMatchObject({ children: [] })
      expect(harness.queryClient.getQueryData(habitKeys.detail('offline-habit-parent'))).toMatchObject({
        children: [expect.objectContaining({ id: 'habit-1', title: 'Read together' })],
      })
    } finally {
      unsubscribe()
    }
  })

  it('optimistically moves a habit under a new parent and restores the tree on failure', async () => {
    seedHabitList([
      makeHabit({ id: 'parent-1', title: 'Parent', children: [], hasSubHabits: false, position: 0 }),
      makeHabit({ id: 'habit-1', title: 'Mover', position: 1 }),
    ], 2)
    const moveGate = createGate()
    harness.setRoute(`PUT ${API.habits.parent('habit-1')}`, () => moveGate.promise.then(() => Response.json({ error: 'Move failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useMoveHabitParent())

    let pendingMove!: Promise<unknown>
    await act(() => { pendingMove = hook.current.mutateAsync({ habitId: 'habit-1', data: { parentId: 'parent-1' } }) })
    await vi.waitFor(() => expect(habitList().map((habit) => habit.id)).toEqual(['parent-1']))
    expect(habitList()[0]).toMatchObject({ hasSubHabits: true, children: [expect.objectContaining({ id: 'habit-1', position: 0 })] })

    await act(async () => { moveGate.release(); await expect(pendingMove).rejects.toThrow() })

    expect(habitList().map((habit) => habit.id)).toEqual(['parent-1', 'habit-1'])
    expect(habitList()[0]).toMatchObject({ hasSubHabits: false, children: [] })
  })

  it('queues a parent move under an offline parent after its create and keeps the tree', async () => {
    setOnline(false)
    seedHabitList([
      makeHabit({ id: 'offline-parent-1', title: 'Parent', children: [], hasSubHabits: false, position: 0 }),
      makeHabit({ id: 'habit-1', title: 'Mover', position: 1 }),
    ], 2)
    const hook = await harness.renderHook(() => useMoveHabitParent())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', data: { parentId: 'offline-parent-1' } }) })

    expect(getAll()).toEqual([expect.objectContaining({ type: 'moveHabitParent', targetEntityId: 'offline-parent-1', dependsOn: ['offline-parent-1'] })])
    expect(habitList().map((habit) => habit.id)).toEqual(['offline-parent-1'])
    expect(habitList()[0]?.children.map((child) => child.id)).toEqual(['habit-1'])
    expect(isInvalidated(habitKeys.list({}))).toBe(false)
    expect(harness.requests).toEqual([])
  })

  it('shows the undo snackbar when a habit delete succeeds', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    harness.setRoute(`DELETE ${API.habits.delete('habit-1')}`, () => new Response(null, { status: 204 }))
    const hook = await harness.renderHook(() => useDeleteHabit())

    await act(async () => { await hook.current.mutateAsync('habit-1') })

    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitDeleted', actionLabel: 'undo.action' })
    expect(habitList()).toEqual([])
    expect(requestRoutes()).toEqual([`DELETE ${API.habits.delete('habit-1')}`])
  })

  it('cancels an offline single delete before Undo restores the habit locally', async () => {
    setOnline(false)
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    const hook = await harness.renderHook(() => useDeleteHabit())

    await act(async () => { await hook.current.mutateAsync('habit-1') })
    expect(habitList()).toEqual([])
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ message: 'undo.habitDeleted', actionLabel: 'undo.action' })
    expect(getAll()).toEqual([expect.objectContaining({ type: 'deleteHabit', targetEntityId: 'habit-1' })])

    await pressUndo()

    await vi.waitFor(() => expect(getAll()).toEqual([]))
    await vi.waitFor(() => expect(habitList().map((habit) => habit.id)).toEqual(['habit-1']))
    expect(harness.requests).toEqual([])
  })

  it.each(['success', 'not-found'] as const)(
    'reconciles a dropped single delete after the final replay response is lost and restore returns %s',
    async (restoreOutcome) => {
      setOnline(false)
      seedHabitList([makeHabit({ id: 'habit-1' })], 1)
      const deleteGate = createGate()
      harness.setRoute(`DELETE ${API.habits.delete('habit-1')}`, () => deleteGate.promise.then(() => Response.json({ error: 'Rejected' }, { status: 400 })))
      harness.setRoute(restoreRoute, () => restoreOutcome === 'success'
        ? new Response(null, { status: 204 })
        : Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
      const hook = await harness.renderHook(() => useDeleteHabit())
      await act(async () => { await hook.current.mutateAsync('habit-1') })
      expect(getAll()).toHaveLength(1)

      let listReads = 0
      const observer = new QueryObserver(harness.queryClient, {
        queryKey: habitKeys.list({}),
        queryFn: () => { listReads += 1; return Promise.resolve([makeHabit({ id: 'habit-1' })]) },
        staleTime: Infinity,
      })
      const unsubscribe = observer.subscribe(() => {})
      try {
        setOnline(true)
        let flush!: Promise<unknown>
        await act(() => { flush = flushQueuedMutations() })
        await vi.waitFor(() => expect(requestRoutes()).toEqual([`DELETE ${API.habits.delete('habit-1')}`]))
        await pressUndo()
        await act(async () => { deleteGate.release(); await flush })

        await vi.waitFor(() => expect(requestRoutes()).toEqual([`DELETE ${API.habits.delete('habit-1')}`, restoreRoute]))
        await vi.waitFor(() => expect(listReads).toBe(2))
      } finally {
        unsubscribe()
      }
      await vi.waitFor(() => expect(habitList().map((habit) => habit.id)).toEqual(['habit-1']))
      expect(getAll()).toEqual([])
      expect(useOfflineSyncStore.getState().drops).toEqual([])
      await vi.waitFor(() => expect(asyncStorageMap.get('@orbit/offline-sync-notices')).toContain('"drops":[]'))
      expect(getModalError(useAppToastStore.getState())).toBeUndefined()
      expect(toasts().some((item) => item.toast.message === 'undo.restored')).toBe(restoreOutcome === 'success')
    },
  )

  it('leaves the habit count to the server when Undo cancels an offline single delete', async () => {
    setOnline(false)
    seedHabitList([makeHabit({ id: 'habit-1' })], 7)
    const hook = await harness.renderHook(() => useDeleteHabit())
    await act(async () => { await hook.current.mutateAsync('habit-1') })
    harness.queryClient.setQueryData(habitKeys.count(), 7)
    expect(isInvalidated(habitKeys.count())).toBe(false)

    await pressUndo()

    await vi.waitFor(() => expect(isInvalidated(habitKeys.count())).toBe(true))
    expect(harness.queryClient.getQueryData(habitKeys.count())).toBe(7)
  })

  it('restores a habit through the queued path, targets the restore endpoint, and confirms', async () => {
    seedHabitList([makeHabit({ id: 'other' })], 1)
    harness.setRoute(restoreRoute, () => new Response(null, { status: 200 }))
    const hook = await harness.renderHook(() => useRestoreHabit())

    await act(async () => { await hook.current.mutateAsync('habit-1') })

    expect(requestRoutes()).toEqual([restoreRoute])
    expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ kind: 'done', message: 'undo.restored' })
    expect(isInvalidated(habitKeys.list({}))).toBe(true)
  })

  it('surfaces an error toast when a habit restore fails', async () => {
    harness.setRoute(restoreRoute, () => Response.json({ error: 'boom' }, { status: 500 }))
    const hook = await harness.renderHook(() => useRestoreHabit())

    await act(async () => { await expect(hook.current.mutateAsync('habit-1')).rejects.toThrow() })

    expect(getModalError(useAppToastStore.getState())?.toast.message).toBe('undo.restoreFailed')
  })

  it('invalidates lists without an error when dropped-delete restore finds a live habit', async () => {
    seedHabitList([makeHabit({ id: 'habit-1' })], 1)
    harness.setRoute(restoreRoute, () => Response.json({ error: 'Habit not found.', errorCode: 'HABIT_NOT_FOUND' }, { status: 404 }))
    const hook = await harness.renderHook(() => useRestoreHabit())

    await act(async () => {
      await expect(hook.current.mutateAsync({ habitId: 'habit-1', reconcileNotFound: true })).rejects.toThrow()
    })

    expect(getModalError(useAppToastStore.getState())).toBeUndefined()
    expect(isInvalidated(habitKeys.list({}))).toBe(true)
    expect(habitList().map((habit) => habit.id)).toEqual(['habit-1'])
  })

  it.each([
    { input: { habitId: 'habit-1', reconcileNotFound: true as const }, code: 'SERVER_ERROR', status: 500 },
    { input: 'habit-1', code: 'HABIT_NOT_FOUND', status: 404 },
  ])('keeps restore error handling for $code outside dropped-delete reconciliation', async ({ input, code, status }) => {
    harness.setRoute(restoreRoute, () => Response.json({ error: 'Restore failed', errorCode: code }, { status }))
    const hook = await harness.renderHook(() => useRestoreHabit())

    await act(async () => { await expect(hook.current.mutateAsync(input)).rejects.toThrow() })

    expect(getModalError(useAppToastStore.getState())?.toast.message).toBe('undo.restoreFailed')
  })

  it('applies streak, profile, gamification, and linked-goal updates on a fresh online completion', async () => {
    const today = formatAPIDate(new Date())
    harness.queryClient.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1', isBadHabit: false })])
    harness.queryClient.setQueryData(
      habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }),
      [makeHabit({ id: 'habit-1', isBadHabit: false, isOverdue: true, isCompleted: true })],
    )
    harness.queryClient.setQueryData(habitKeys.count(), 1)
    harness.queryClient.setQueryData(tagKeys.lists(), [])
    harness.queryClient.setQueryData(goalKeys.lists(), [createMockGoal({ id: 'goal-1', currentValue: 0, targetValue: 10, progressPercentage: 0 })])
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', currentStreak: 0, hasCompletedOnboarding: true }))
    harness.queryClient.setQueryData(gamificationKeys.profile(), createMockGamificationProfile({ totalXp: 100 }))
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json({
      ...makeLogResponse('log-1', { isFirstCompletionToday: true, currentStreak: 3 }),
      xpEarned: 25,
      linkedGoalUpdates: [{ goalId: 'goal-1', title: 'Read 12 Books', newProgress: 4, targetValue: 10 }],
      newAchievementIds: [],
    }))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })

    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().allDoneCelebratedDate).toBe(today)
    expect(harness.queryClient.getQueryData<Profile>(profileKeys.detail())?.currentStreak).toBe(3)
    expect(harness.queryClient.getQueryData<Goal[]>(goalKeys.lists())?.[0]).toMatchObject({ currentValue: 4, progressPercentage: 40 })
    expect(harness.queryClient.getQueryData<GamificationProfile>(gamificationKeys.profile())?.totalXp).toBe(125)
    for (const key of [goalKeys.lists(), gamificationKeys.profile(), profileKeys.detail()]) expect(isInvalidated(key)).toBe(true)
  })

  it('celebrates the last Today log through the real store', async () => {
    const today = formatAPIDate(new Date())
    harness.queryClient.setQueryData(habitKeys.list({ dateFrom: today, dateTo: today, includeOverdue: true, completeDay: true }), [
      makeHabit({ id: 'first', dueDate: today, scheduledDates: [today], isLoggedInRange: true }),
      makeHabit({ id: 'last', dueDate: today, scheduledDates: [today], isLoggedInRange: false }),
    ])
    harness.setRoute(`POST ${API.habits.log('last')}`, () => Response.json(makeLogResponse('log-last')))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'last', intent: 'log' }) })

    expect(useUIStore.getState().activeCelebration?.kind).toBe('all-done')
    expect(useUIStore.getState().activeCelebration?.payload).toEqual({ count: 2 })
  })
})
