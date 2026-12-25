import { QueryClientProvider, QueryObserver, useQuery } from '@tanstack/react-query'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import { makeEnrichedHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { SwitchProps } from '@orbit/shared/contracts/forms'
import type { ChecklistItem, HabitDetail, HabitFullDetail, HabitScheduleItem, UpdateHabitRequest } from '@orbit/shared/types/habit'
import { createGate, installHabitHookHarness, makeHabit, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { Switch } from '@/components/ui/switch'
import { getAll } from '@/lib/offline-queue'

const harness = installHabitHookHarness()
const listKey = habitKeys.list({})

const makeDetail = (overrides: Partial<HabitDetail> = {}): HabitDetail => ({ ...makeHabit(), children: [], ...overrides })
const makeMetrics = () => ({ currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null })
const readList = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(listKey) ?? []

describe('mobile habit hooks update, sub-habit, checklist and detail caches', () => {
  it('keeps an offline parent reference in one update with its existing dependency list', async () => {
    setOnline(false)
    const hook = await harness.renderHook(() => useUpdateHabit())
    const request: UpdateHabitRequest = { title: 'Read', isBadHabit: false, parentId: 'offline-habit-parent', checklistItems: [{ text: 'Same', isChecked: true }, { text: 'Same', isChecked: false }], goalIds: [], tagIds: [] }
    await act(async () => { await hook.current.mutateAsync({ habitId: 'offline-habit-source', data: request, dependsOn: ['offline-habit-source'] }) })
    expect(harness.requests).toEqual([])
    expect(getAll()).toEqual([expect.objectContaining({ type: 'updateHabit', endpoint: API.habits.update('offline-habit-source'), method: 'PUT', payload: request, dependsOn: ['offline-habit-source', 'offline-habit-parent'] })])
  })

  it('rejects an overlong update description before queuing or sending', async () => {
    const hook = await harness.renderHook(() => useUpdateHabit())
    await act(async () => {
      await expect(hook.current.mutateAsync({ habitId: 'habit-1', data: { title: 'Test', description: 'x'.repeat(10001), isBadHabit: false } })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' })
    })
    expect(getAll()).toEqual([])
    expect(harness.requests.filter((request) => request.method === 'PUT')).toEqual([])
  })

  it('falls back to today for optimistic offline creates when the payload dueDate is an empty string', async () => {
    setOnline(false)
    harness.queryClient.setQueryData(listKey, [])
    const hook = await harness.renderHook(() => useCreateHabit())
    await act(async () => { await hook.current.mutateAsync({ title: 'Offline workout', frequencyUnit: 'Day', dueDate: '' }) })
    expect(readList()).toEqual([expect.objectContaining({ title: 'Offline workout', dueDate: '2026-09-12', scheduledDates: ['2026-09-12'], instances: [{ date: '2026-09-12', status: 'Pending', logId: null }] })])
  })

  it('queues a sub-habit under an offline parent with a dependency and optimistic child row', async () => {
    setOnline(false)
    harness.queryClient.setQueryData(listKey, [makeHabit({ id: 'offline-parent-1', title: 'Parent', children: [], hasSubHabits: false })])
    harness.queryClient.setQueryData(habitKeys.detail('offline-parent-1'), makeDetail({ id: 'offline-parent-1', title: 'Parent' }))
    const hook = await harness.renderHook(() => useCreateSubHabit())
    await act(async () => { await hook.current.mutateAsync({ parentId: 'offline-parent-1', data: { title: 'Warmup' } }) })

    const parent = readList()[0]
    const child = parent?.children[0]
    expect(parent?.hasSubHabits).toBe(true)
    expect(child?.id).toMatch(/^offline-habit-/)
    expect(child).toMatchObject({ title: 'Warmup', dueDate: '2025-01-01', instances: [{ date: '2025-01-01', status: 'Pending', logId: null }] })
    expect(harness.queryClient.getQueryData<HabitDetail>(habitKeys.detail('offline-parent-1'))?.children[0]).toMatchObject({ id: child?.id, title: 'Warmup' })
    expect(getAll()).toEqual([expect.objectContaining({ type: 'createSubHabit', targetEntityId: 'offline-parent-1', clientEntityId: child?.id, dependsOn: ['offline-parent-1'] })])
    expect(harness.requests).toEqual([])
    expect(harness.queryClient.getQueryState(listKey)?.isInvalidated).toBe(false)
  })

  it('restores checklist state after an optimistic update fails', async () => {
    const originalItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: false }]
    const newItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: true }]
    harness.queryClient.setQueryData(listKey, [makeHabit({ id: 'habit-1', checklistItems: originalItems })])
    const gate = createGate()
    harness.setRoute(`PUT ${API.habits.checklist('habit-1')}`, () => gate.promise.then(() => Response.json({ error: 'Checklist failed' }, { status: 500 })))
    const hook = await harness.renderHook(() => useUpdateChecklist())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync({ habitId: 'habit-1', items: newItems }) })
    await vi.waitFor(() => expect(readList()[0]?.checklistItems).toEqual(newItems))

    await act(async () => { gate.release(); await expect(pending).rejects.toThrow() })
    expect(readList()[0]?.checklistItems).toEqual(originalItems)
  })

  it('optimistically updates the detail and fullDetail caches when present', async () => {
    const originalItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: false }]
    const newItems: ChecklistItem[] = [{ text: 'Step 1', isChecked: true }]
    const detailKey = habitKeys.detail('habit-1')
    const fullKey = habitKeys.fullDetail('habit-1')
    harness.queryClient.setQueryData(listKey, [makeHabit({ id: 'habit-1', checklistItems: originalItems })])
    harness.queryClient.setQueryData(detailKey, makeDetail({ id: 'habit-1', title: 'Test', checklistItems: originalItems }))
    harness.queryClient.setQueryData(fullKey, { habit: makeDetail({ id: 'habit-1', title: 'Test', checklistItems: originalItems }), metrics: makeMetrics(), logs: [] } satisfies HabitFullDetail)
    const gate = createGate()
    harness.setRoute(`PUT ${API.habits.checklist('habit-1')}`, () => gate.promise.then(() => Response.json({ error: 'boom' }, { status: 500 })))
    const hook = await harness.renderHook(() => useUpdateChecklist())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync({ habitId: 'habit-1', items: newItems }) })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.checklistItems).toEqual(newItems))
    expect(harness.queryClient.getQueryData<HabitFullDetail>(fullKey)?.habit.checklistItems).toEqual(newItems)

    await act(async () => { gate.release(); await expect(pending).rejects.toThrow() })
    expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.checklistItems).toEqual(originalItems)
    expect(harness.queryClient.getQueryData<HabitFullDetail>(fullKey)?.habit.checklistItems).toEqual(originalItems)
  })

  it('cancels both detail queries before optimistically editing a habit', async () => {
    const detailKey = habitKeys.detail('habit-1')
    const fullKey = habitKeys.fullDetail('habit-1')
    harness.queryClient.setQueryData(listKey, [makeHabit({ id: 'habit-1' })])
    harness.queryClient.setQueryData(detailKey, makeDetail({ id: 'habit-1', title: 'Cached' }))
    harness.queryClient.setQueryData(fullKey, { habit: makeDetail({ id: 'habit-1', title: 'Cached' }), metrics: makeMetrics(), logs: [] } satisfies HabitFullDetail)
    const parentKey = habitKeys.detail('parent-1')
    harness.queryClient.setQueryData(parentKey, makeDetail({ id: 'parent-1', title: 'Parent', children: [makeDetail({ id: 'habit-1', title: 'Cached' })] }))
    const staleRead = createGate()
    const staleReads = [detailKey, fullKey, parentKey].map((queryKey) => harness.queryClient.fetchQuery({ queryKey, staleTime: 0, queryFn: () => staleRead.promise.then(() => ({ title: 'Stale read' })) }).catch((error: unknown) => error))
    expect(harness.queryClient.getQueryState(detailKey)?.fetchStatus).toBe('fetching')
    expect(harness.queryClient.getQueryState(fullKey)?.fetchStatus).toBe('fetching')
    const otherKey = habitKeys.fullDetail('habit-2')
    const otherRead = harness.queryClient.fetchQuery({ queryKey: otherKey, queryFn: () => staleRead.promise.then(() => ({ title: 'Other read' })) })
    harness.setRoute(`PUT ${API.habits.update('habit-1')}`, () => new Response(null, { status: 204 }))
    const hook = await harness.renderHook(() => useUpdateHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', data: { title: 'Habit', isBadHabit: false, dueTime: '10:15' } }) })
    expect(harness.queryClient.getQueryState(detailKey)?.fetchStatus).toBe('idle')
    expect(harness.queryClient.getQueryState(fullKey)?.fetchStatus).toBe('idle')
    expect(harness.queryClient.getQueryState(parentKey)?.fetchStatus).toBe('idle')
    expect(harness.queryClient.getQueryState(otherKey)?.fetchStatus).toBe('fetching')

    await act(async () => { staleRead.release(); await Promise.all([...staleReads, otherRead]) })
    expect(harness.queryClient.getQueryData(otherKey)).toEqual({ title: 'Other read' })
    expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.title).toBe('Habit')
    expect(harness.queryClient.getQueryData<HabitFullDetail>(fullKey)?.habit.title).toBe('Cached')
    expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.dueTime).toBe('10:15')
    expect(harness.queryClient.getQueryData<HabitDetail>(parentKey)?.children[0]?.title).toBe('Habit')
  })

  it.each([false, true])('keeps B saved and refetched when A fails, embedded child=%s', async (embedded) => {
    const original = makeEnrichedHabitDetail()
    const target = embedded ? original.children[0]! : original
    const key = habitKeys.detail(original.id)
    const otherKey = habitKeys.detail('habit-b')
    const other: HabitDetail = { ...makeEnrichedHabitDetail(), id: 'habit-b', title: 'Original B', children: [] }
    const saved: HabitDetail = { ...other, title: 'Saved B from server' }
    harness.queryClient.setQueryData(key, original)
    harness.queryClient.setQueryData(otherKey, other)
    let otherReads = 0
    const observer = new QueryObserver(harness.queryClient, { queryKey: otherKey, queryFn: () => { otherReads += 1; return saved }, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    const gate = createGate()
    harness.setRoute(`PUT ${API.habits.update(target.id)}`, () => gate.promise.then(() => Response.json({ error: 'A failed' }, { status: 500 })))
    harness.setRoute(`PUT ${API.habits.update(other.id)}`, () => new Response(null, { status: 204 }))
    const hook = await harness.renderHook(() => ({ first: useUpdateHabit(), second: useUpdateHabit() }))
    const readTarget = () => {
      const detail = harness.queryClient.getQueryData<HabitDetail>(key)
      return embedded ? detail?.children[0] : detail
    }

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.first.mutateAsync({ habitId: target.id, data: { title: 'Pending A', isBadHabit: false } }) })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.path === API.habits.update(target.id))).toBe(true))
    expect(readTarget()?.title).toBe('Pending A')

    await act(async () => { await hook.current.second.mutateAsync({ habitId: other.id, data: { title: 'Saving B', isBadHabit: false } }) })
    await vi.waitFor(() => expect(harness.queryClient.getQueryData(otherKey)).toEqual(saved))
    expect(otherReads).toBe(1)
    expect(readTarget()?.title).toBe('Pending A')

    await act(async () => { gate.release(); await expect(pending).rejects.toMatchObject({ status: 500 }) })
    expect(harness.queryClient.getQueryData(otherKey)).toEqual(saved)
    expect(harness.queryClient.getQueryData(key)).toEqual(original)
    unsubscribe()
  })

  it.each([false, true])('updates checked and enriched detail fields before rejection, embedded child=%s', async (embedded) => {
    const detail = makeEnrichedHabitDetail()
    const target = embedded ? detail.children[0]! : detail
    const key = habitKeys.detail(detail.id)
    harness.queryClient.setQueryData(key, detail)
    const gate = createGate()
    harness.setRoute(`PUT ${API.habits.update(target.id)}`, () => gate.promise.then(() => Response.json({ error: 'Update failed' }, { status: 500 })))
    function Probe() {
      const { data } = useQuery({ queryKey: key, queryFn: () => detail, enabled: false })
      const { mutate } = useUpdateHabit()
      const habit = embedded ? data?.children[0] : data
      return <Switch label="Slip alert" checked={habit?.slipAlertEnabled ?? false} onChange={() => mutate({ habitId: target.id, data: {
        title: 'Changed', isBadHabit: true, slipAlertEnabled: false, goalIds: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [],
      } })} />
    }
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<QueryClientProvider client={harness.queryClient}><Probe /></QueryClientProvider>) })
    const toggle = () => tree.root.findAllByType(Switch)[0]!.props as SwitchProps
    expect(toggle().checked).toBe(true)

    await act(() => { toggle().onChange(false) })
    await vi.waitFor(async () => { await act(async () => {}); expect(toggle().checked).toBe(false) })
    const updated = harness.queryClient.getQueryData<HabitDetail>(key)
    expect(embedded ? updated?.children[0] : updated).toMatchObject({ title: 'Changed', reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [] })
    if (!embedded) expect(updated?.linkedGoals).toEqual([])

    gate.release()
    await vi.waitFor(async () => { await act(async () => {}); expect(toggle().checked).toBe(true) })
    expect(harness.queryClient.getQueryData(key)).toEqual(detail)
    await act(() => { tree.unmount() })
  })
})
