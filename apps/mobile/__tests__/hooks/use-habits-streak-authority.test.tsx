import * as Sentry from '@sentry/react-native'
import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { createMockHabitScheduleChild, createMockProfile } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys, resetAccountQueries, tagKeys } from '@orbit/shared/query'
import type { HabitDetail, HabitScheduleItem } from '@orbit/shared/types/habit'
import { getModalError } from '@orbit/shared/stores'
import { formatAPIDate, getAccountDay, normalizeHabits } from '@orbit/shared/utils'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkMoveHabitParent } from '@/hooks/use-bulk-move-habit-parent'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { setAccountId } from '@/lib/account-scope'
import { getAll } from '@/lib/offline-queue'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'

vi.unmock('@/lib/sentry')

const harness = installHabitHookHarness()

const isInvalidated = (key: readonly unknown[]) => harness.queryClient.getQueryState(key)?.isInvalidated
const celebration = () => useUIStore.getState().activeCelebration
const bulkLogRoute = `POST ${API.habits.bulkLog}`
const settleChains = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

function seedHabitList(habits: HabitScheduleItem[], key: readonly unknown[] = habitKeys.list({})) {
  harness.queryClient.setQueryData(key, habits)
  harness.queryClient.setQueryData(habitKeys.count(), habits.length)
  harness.queryClient.setQueryData(tagKeys.lists(), [])
  harness.queryClient.setQueryData(goalKeys.lists(), [])
}

function makeDetail(id: string, children: HabitDetail['children'] = []): HabitDetail {
  return { ...makeHabit({ id }), children }
}

const seedProfile = () => harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', currentStreak: 2 }))

function bulkResults(items: { habitId: string }[], logId: string | null = 'confirmed-log') {
  return items.map((item, index) => ({ index, status: 'Success' as const, habitId: item.habitId, logId, error: null }))
}

async function bulkLog(items: { habitId: string }[]) {
  const hook = await harness.renderHook(() => useBulkLogHabits())
  await act(async () => { await hook.current.mutateAsync(items) })
  await settleChains()
}

describe('mobile habit hooks response streak authority, bulk streak moments, bulk parent moves and bad parent slips', () => {
  const scenarios: { name: string; previousStreak?: number | null; currentStreak?: number | null; bad?: boolean; expected: string | null }[] = [
    { name: 'restart', previousStreak: 0, currentStreak: 1, expected: 'daily-streak' },
    { name: 'normal first log with stale profile', previousStreak: 4, currentStreak: 5, expected: 'daily-streak' },
    { name: 'second log', previousStreak: 5, currentStreak: 5, expected: null },
    { name: 'unchanged streak', previousStreak: 0, currentStreak: 0, expected: null },
    { name: 'missing previous streak', currentStreak: 5, expected: null },
    { name: 'null previous streak replay', previousStreak: null, currentStreak: 1, expected: null },
    { name: 'milestone', previousStreak: 6, currentStreak: 7, expected: 'streak' },
    { name: 'slip', previousStreak: 4, currentStreak: 5, bad: true, expected: null },
  ]

  it.each(scenarios)('uses the single response for $name', async ({ previousStreak, currentStreak, bad, expected }) => {
    seedHabitList([makeHabit({ isBadHabit: bad ?? false })])
    seedProfile()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('confirmed-log', { isFirstCompletionToday: true, previousStreak, currentStreak: currentStreak ?? 0 })))
    const hook = await harness.renderHook(() => useLogHabit())

    await act(async () => { await hook.current.mutateAsync({ habitId: 'habit-1', intent: 'log' }) })

    expect(celebration()?.kind ?? null).toBe(expected)
    if (expected) expect(celebration()?.payload).toEqual({ streak: currentStreak })
  })

  it.each([
    ...scenarios,
    { name: 'null current streak replay', previousStreak: 0, currentStreak: null, expected: null },
    { name: 'null transition replay', previousStreak: null, currentStreak: null, expected: null },
    { name: 'missing current streak', previousStreak: 4, currentStreak: undefined, expected: null },
  ])('uses the bulk response for $name', async ({ previousStreak, currentStreak, bad, expected }) => {
    seedHabitList([makeHabit({ isBadHabit: bad ?? false })])
    seedProfile()
    harness.setRoute(bulkLogRoute, () => Response.json({ previousStreak, currentStreak, results: bulkResults([{ habitId: 'habit-1' }]) }))

    await bulkLog([{ habitId: 'habit-1' }])

    expect(celebration()?.kind ?? null).toBe(expected)
    if (expected) expect(celebration()?.payload).toEqual({ streak: currentStreak })
  })

  it.each([
    { name: 'extension in first chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension in second chunk', firstPrevious: 0, firstCurrent: 0, secondPrevious: 0, secondCurrent: 1, badFirst: false, expected: true },
    { name: 'extension reversed by a later slip', firstPrevious: 4, firstCurrent: 5, secondPrevious: 5, secondCurrent: 4, badFirst: false, expected: false },
    { name: 'only slips in the moving chunk', firstPrevious: 0, firstCurrent: 1, secondPrevious: 1, secondCurrent: 1, badFirst: true, expected: false },
  ])('keeps response fields with their matching results: $name', async (scenario) => {
    const habits = Array.from({ length: 101 }, (_, index) => makeHabit({ id: `habit-${index}`, isBadHabit: index < 100 ? scenario.badFirst : scenario.secondCurrent < scenario.secondPrevious }))
    seedHabitList(habits)
    seedProfile()
    const chunks = [{ previousStreak: scenario.firstPrevious, currentStreak: scenario.firstCurrent }, { previousStreak: scenario.secondPrevious, currentStreak: scenario.secondCurrent }]
    harness.setRoute(bulkLogRoute, ({ body }) => {
      const items = (body as { items: { habitId: string }[] }).items
      return Response.json({ ...chunks[items.length > 1 ? 0 : 1], results: bulkResults(items) })
    })

    await bulkLog(habits.map(({ id }) => ({ habitId: id })))

    expect(harness.requests.filter((request) => request.path === API.habits.bulkLog)).toHaveLength(2)
    expect(celebration()?.kind ?? null).toBe(scenario.expected ? 'daily-streak' : null)
    if (scenario.expected) expect(celebration()?.payload).toEqual({ streak: 1 })
    expect(useUIStore.getState().queuedCelebrations).toEqual([])
    expect(useUIStore.getState().dailyStreakMomentDate).toBe(scenario.expected ? formatAPIDate(new Date()) : '')
  })

  it('shows the bulk streak feedback only after the profile is cached', async () => {
    seedHabitList([makeHabit()])
    const profileGate = createGate()
    harness.setRoute(`GET ${API.profile.get}`, () => profileGate.promise.then(() => Response.json(createMockProfile({ timeZone: 'UTC' }))))
    harness.setRoute(bulkLogRoute, () => Response.json({ previousStreak: 4, currentStreak: 5, results: bulkResults([{ habitId: 'habit-1' }]) }))
    const hook = await harness.renderHook(() => useBulkLogHabits())

    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync([{ habitId: 'habit-1' }]) })
    await settleChains()
    expect(celebration()).toBeNull()
    expect(useUIStore.getState().dailyStreakMomentDate).toBe('')
    expect(harness.requests.filter((request) => request.path === API.habits.bulkLog)).toEqual([])

    await act(async () => { profileGate.release(); await pending })
    await vi.waitFor(() => expect(celebration()?.kind).toBe('daily-streak'))
  })

  it('shows no bulk streak feedback while the profile cannot resolve', async () => {
    seedHabitList([makeHabit()])
    harness.setRoute(`GET ${API.profile.get}`, () => Promise.reject(new TypeError('Network request failed')))
    harness.setRoute(bulkLogRoute, () => Response.json({ previousStreak: 4, currentStreak: 5, results: bulkResults([{ habitId: 'habit-1' }]) }))

    await bulkLog([{ habitId: 'habit-1' }])

    expect(harness.queryClient.getQueryData(profileKeys.detail())).toBeUndefined()
    expect(celebration()).toBeNull()
    expect(useUIStore.getState().dailyStreakMomentDate).toBe('')
  })

  it('does not attribute another bulk log extension to a cached no-op habit', async () => {
    seedHabitList([makeHabit()])
    seedProfile()
    harness.setRoute(bulkLogRoute, () => Response.json({ previousStreak: 4, currentStreak: 5, results: [
      { index: 0, status: 'Success', habitId: 'habit-1', logId: null, error: null },
      { index: 1, status: 'Success', habitId: 'uncached', logId: 'confirmed-log', error: null },
    ] }))

    await bulkLog([{ habitId: 'habit-1' }, { habitId: 'uncached' }])

    expect(celebration()).toBeNull()
    expect(useUIStore.getState().dailyStreakMomentDate).toBe('')
  })

  it('sends three selected habits in one API execution and refreshes the habit caches', async () => {
    const request = { habitIds: [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ], parentId: null }
    const response = { results: request.habitIds.map((habitId, index) => ({ index, habitId, status: 'Success' as const })) }
    seedHabitList([makeHabit()])
    harness.setRoute(`POST ${API.habits.bulkParent}`, () => Response.json(response))
    const hook = await harness.renderHook(() => useBulkMoveHabitParent())

    await act(async () => { expect(await hook.current.mutateAsync(request)).toEqual(response) })

    expect(harness.requests.filter((item) => item.path === API.habits.bulkParent)).toEqual([expect.objectContaining({ method: 'POST', body: request })])
    expect(isInvalidated(habitKeys.list({}))).toBe(true)
    expect(getAll()).toEqual([])
  })

  describe('API-owned bad parent slips', () => {
    it.each([
      { name: 'first child', childId: 'first', intent: 'log' as const, before: 0, after: 0 },
      { name: 'last child', childId: 'second', intent: 'log' as const, before: 0, after: 1 },
      { name: 'undo child', childId: 'first', intent: 'unlog' as const, before: 1, after: 0 },
    ])('refreshes parent reads after $name without queuing a parent write', async (scenario) => {
      const date = '2026-09-12'
      const parentLog = { id: 'parent-slip', date, value: 1, createdAtUtc: '2026-09-12T12:00:00Z' }
      seedHabitList([makeHabit({
        id: 'parent', isBadHabit: true, isLoggedInRange: scenario.before > 0, hasSubHabits: true,
        children: ['first', 'second'].map((id) => {
          const slipped = scenario.intent === 'unlog' || (scenario.name === 'last child' && id === 'first')
          return createMockHabitScheduleChild({ id, isBadHabit: true, isLoggedInRange: slipped,
            instances: [{ date, status: slipped ? 'Completed' : 'Pending', logId: slipped ? `slip:${id}` : null }] })
        }),
      })], habitKeys.list({ dateFrom: date, dateTo: date }))
      const readParentLogs = vi.fn(() => Promise.resolve(scenario.after ? [parentLog] : []))
      const unsubscribe = new QueryObserver(harness.queryClient, {
        queryKey: habitKeys.logs('parent'), queryFn: readParentLogs, initialData: scenario.before ? [parentLog] : [], staleTime: Infinity,
      }).subscribe(() => {})
      const parentKeys = [habitKeys.detail('parent'), habitKeys.fullDetail('parent'), habitKeys.metrics('parent'), profileKeys.detail(), gamificationKeys.profile()]
      for (const key of parentKeys) harness.queryClient.setQueryData(key, {})
      harness.setRoute(`POST ${API.habits.log(scenario.childId)}`, () => Response.json(makeLogResponse('child-log', { currentStreak: 0 })))
      const hook = await harness.renderHook(() => useLogHabit())

      try {
        await act(async () => { await hook.current.mutateAsync({ habitId: scenario.childId, date, intent: scenario.intent }) })
        await vi.waitFor(() => {
          expect(readParentLogs).toHaveBeenCalledTimes(1)
          expect(harness.queryClient.getQueryData(habitKeys.logs('parent'))).toEqual(scenario.after ? [parentLog] : [])
        })
        for (const key of parentKeys) expect(isInvalidated(key), JSON.stringify(key)).toBe(true)
        expect(harness.requests.filter((request) => request.method === 'POST').map((request) => request.path)).toEqual([API.habits.log(scenario.childId)])
        expect(getAll()).toEqual([])
      } finally {
        unsubscribe()
      }
    })

    it('keeps queued child slips pending server reconciliation and pins their occurrence date', async () => {
      seedHabitList([makeHabit({ id: 'parent', isBadHabit: true, hasSubHabits: true, children: [createMockHabitScheduleChild({ id: 'first', isBadHabit: true }), createMockHabitScheduleChild({ id: 'second', isBadHabit: true })] })])
      harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
      harness.queryClient.setQueryData(habitKeys.detail('parent'), {})
      vi.setSystemTime(new Date('2026-09-12T23:00:00Z'))
      setOnline(false)
      const hook = await harness.renderHook(() => useLogHabit())

      for (const habitId of ['first', 'second']) await act(async () => { await hook.current.mutateAsync({ habitId, intent: 'log' }) })

      expect(harness.queryClient.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.[0]?.isLoggedInRange).toBe(false)
      expect(getAll()).toEqual([expect.objectContaining({ payload: { date: '2026-09-13' }, targetEntityId: 'first' }), expect.objectContaining({ payload: { date: '2026-09-13' }, targetEntityId: 'second' })])
      expect(isInvalidated(habitKeys.detail('parent'))).toBeFalsy()
    })

    it('refreshes parent reads after confirmed bulk logs and pins undated items', async () => {
      seedHabitList([])
      seedProfile()
      for (const key of [habitKeys.detail('first'), habitKeys.fullDetail('first')]) harness.queryClient.setQueryData(key, {})
      const items = [{ habitId: 'first' }, { habitId: 'second' }]
      harness.setRoute(bulkLogRoute, () => Response.json({ results: bulkResults(items, 'child-log') }))

      await bulkLog(items)

      expect(isInvalidated(habitKeys.detail('first'))).toBe(true)
      expect(isInvalidated(habitKeys.fullDetail('first'))).toBe(true)
      expect(harness.requests.filter((request) => request.path === API.habits.bulkLog)).toEqual([expect.objectContaining({ body: { items: items.map((item) => ({ ...item, date: '2026-09-12' })) } })])
    })
  })
})

describe('mobile habit hooks log request account day', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-09-12T23:00:00Z'))
    vi.stubEnv('TZ', 'Pacific/Kiritimati')
    expect(getAccountDay(new Date())).toBe('2026-09-13')
  })

  afterEach(() => { vi.unstubAllEnvs() })

  it.each(['log', 'unlog', 'bulk log', 'bulk skip'] as const)('keeps a saved sibling log when the undated %s of the other sub-habit fails later', async (operation) => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string, done: boolean) => createMockHabitScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      isCompleted: done, isLoggedInRange: done, instances: [{ date: today, status: done ? 'Completed' : 'Pending', logId: done ? 'log-a' : null }] })
    const before = [makeHabit({ id: 'parent', dueDate: today, hasSubHabits: true, children: [child('a', operation === 'unlog'), child('b', false)] })]
    seedHabitList(before, key)
    seedProfile()
    const failA = createGate()
    const rejectA = () => failA.promise.then(() => Response.json({ error: 'A failed' }, { status: 400 }))
    for (const route of [API.habits.log('a'), API.habits.bulkLog, API.habits.bulkSkip]) harness.setRoute(`POST ${route}`, rejectA)
    harness.setRoute(`POST ${API.habits.log('b')}`, () => Response.json(makeLogResponse('log-b')))
    const hook = await harness.renderHook(() => ({ log: useLogHabit(), bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits() }))

    let pendingA!: Promise<string>
    await act(() => {
      const write = {
        log: () => hook.current.log.mutateAsync({ habitId: 'a', intent: 'log' }), unlog: () => hook.current.log.mutateAsync({ habitId: 'a', intent: 'unlog' }),
        'bulk log': () => hook.current.bulkLog.mutateAsync([{ habitId: 'a' }]), 'bulk skip': () => hook.current.bulkSkip.mutateAsync([{ habitId: 'a' }]),
      }[operation]
      pendingA = write().then(() => 'settled', () => 'rejected')
    })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.method === 'POST')).toBe(true))
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
    await act(async () => { failA.release(); expect(await pendingA).toBe(operation.startsWith('bulk') ? 'settled' : 'rejected') })

    const list = harness.queryClient.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    expect(useAppToastStore.getState().queue).toEqual([])
    expect(getModalError(useAppToastStore.getState()) !== undefined).toBe(!operation.startsWith('bulk'))
  })

  describe('failed delete of one sub-habit', () => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string) => createMockHabitScheduleChild({ id, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }] })
    const parent = () => makeHabit({ id: 'parent', dueDate: today, hasSubHabits: true, children: [child('a'), child('b')] })
    const childRows = () => harness.queryClient.getQueryData<HabitScheduleItem[]>(key)![0]!.children
    const holdDeleteOfA = () => {
      const failA = createGate()
      harness.setRoute(`DELETE ${API.habits.delete('a')}`, () => failA.promise.then(() => Response.json({ error: 'A failed' }, { status: 400 })))
      harness.setRoute(`POST ${API.habits.log('b')}`, () => Response.json(makeLogResponse('log-b')))
      return failA
    }
    const startDeleteOfA = async (hook: { current: { del: ReturnType<typeof useDeleteHabit> } }) => {
      let pending!: Promise<string>
      await act(() => { pending = hook.current.del.mutateAsync('a').then(() => 'settled', () => 'rejected') })
      await vi.waitFor(() => expect(harness.requests.some((request) => request.method === 'DELETE')).toBe(true))
      return { settled: pending }
    }

    it('keeps a saved sibling log and puts back only the deleted sub-habit', async () => {
      const before = [parent()]
      const detailKey = habitKeys.detail('parent')
      seedHabitList(before, key)
      harness.queryClient.setQueryData(detailKey, makeDetail('parent', before[0]!.children))
      seedProfile()
      const failA = holdDeleteOfA()
      const hook = await harness.renderHook(() => ({ del: useDeleteHabit(), log: useLogHabit() }))

      const pendingA = (await startDeleteOfA(hook)).settled
      expect(childRows().map((row) => row.id)).toEqual(['b'])
      await act(async () => { await hook.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
      await act(async () => { failA.release(); expect(await pendingA).toBe('rejected') })

      const list = harness.queryClient.getQueryData<HabitScheduleItem[]>(key)!
      expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
      expect(list[0]?.children[1]).toMatchObject({ id: 'b', isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
      expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
      expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.children.map((row) => row.id)).toEqual(['a', 'b'])
    })

    it('keeps a sibling log when the undo takes a queued delete back', async () => {
      seedHabitList([parent()], key)
      seedProfile()
      setOnline(false)
      const hook = await harness.renderHook(() => ({ del: useDeleteHabit(), log: useLogHabit() }))

      await act(async () => { await hook.current.del.mutateAsync('a') })
      expect(getAll().map((request) => request.endpoint)).toEqual([API.habits.delete('a')])
      await act(async () => { await hook.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
      await act(async () => { useAppToastStore.getState().triggerAction(); await Promise.resolve() })

      await vi.waitFor(() => expect(childRows().map((row) => [row.id, row.isCompleted])).toEqual([['a', false], ['b', true]]))
      expect(getAll().map((request) => request.endpoint)).not.toContain(API.habits.delete('a'))
    })

    it('keeps a newer write of a detail cache', async () => {
      const detailKey = habitKeys.detail('parent')
      seedHabitList([parent()], key)
      harness.queryClient.setQueryData(detailKey, makeDetail('parent', parent().children))
      const failA = holdDeleteOfA()
      const hook = await harness.renderHook(() => ({ del: useDeleteHabit() }))

      const pendingA = (await startDeleteOfA(hook)).settled
      harness.queryClient.setQueryData(detailKey, { ...harness.queryClient.getQueryData<HabitDetail>(detailKey)!, title: 'Renamed meanwhile' })
      await act(async () => { failA.release(); expect(await pendingA).toBe('rejected') })

      expect(harness.queryClient.getQueryData<HabitDetail>(detailKey)?.title).toBe('Renamed meanwhile')
    })
  })

  it.each(['skip', 'edit', 'checklist'] as const)('keeps a saved log of the other sub-habit when the %s of a sub-habit fails later', async (operation) => {
    const today = '2026-09-12'
    const key = habitKeys.list({ dateFrom: today, dateTo: today })
    const child = (id: string) => createMockHabitScheduleChild({ id, title: `Habit ${id}`, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: today, scheduledDates: [today],
      instances: [{ date: today, status: 'Pending', logId: null }] })
    const before = [makeHabit({ id: 'parent', dueDate: today, hasSubHabits: true, children: [child('a'), child('b')] })]
    seedHabitList(before, key)
    seedProfile()
    const failA = createGate()
    const rejectA = () => failA.promise.then(() => Response.json({ error: 'A failed' }, { status: 400 }))
    harness.setRoute(`POST ${API.habits.skip('a')}`, rejectA)
    harness.setRoute(`PUT ${API.habits.update('a')}`, rejectA)
    harness.setRoute(`PUT ${API.habits.checklist('a')}`, rejectA)
    harness.setRoute(`POST ${API.habits.log('b')}`, () => Response.json(makeLogResponse('log-b')))
    const hook = await harness.renderHook(() => ({ log: useLogHabit(), skip: useSkipHabit(), edit: useUpdateHabit(), checklist: useUpdateChecklist() }))

    let pendingA!: Promise<string>
    await act(() => {
      const write = {
        skip: () => hook.current.skip.mutateAsync({ habitId: 'a' }),
        edit: () => hook.current.edit.mutateAsync({ habitId: 'a', data: { title: 'Edited a', isBadHabit: false } }),
        checklist: () => hook.current.checklist.mutateAsync({ habitId: 'a', items: [{ text: 'Step', isChecked: false }] }),
      }[operation]
      pendingA = write().then(() => 'settled', () => 'rejected')
    })
    await vi.waitFor(() => expect(harness.requests.some((request) => request.method !== 'GET')).toBe(true))
    await act(async () => { await hook.current.log.mutateAsync({ habitId: 'b', intent: 'log' }) })
    await act(async () => { failA.release(); expect(await pendingA).toBe('rejected') })

    const list = harness.queryClient.getQueryData<HabitScheduleItem[]>(key)!
    expect(list[0]?.children[0]).toEqual(before[0]?.children[0])
    expect(list[0]?.children[1]).toMatchObject({ isCompleted: true, instances: [{ date: today, status: 'Completed' }] })
    expect(normalizeHabits(list).get('b')?.isCompleted).toBe(true)
    if (operation === 'skip') expect(getModalError(useAppToastStore.getState())).toBeDefined()
  })

  it('restores the whole list when a failed edit changed the parent', async () => {
    const before = [makeHabit({ id: 'parent', hasSubHabits: false }), makeHabit({ id: 'a' })]
    seedHabitList(before)
    harness.setRoute(`PUT ${API.habits.update('a')}`, () => Response.json({ error: 'Move failed' }, { status: 400 }))
    const hook = await harness.renderHook(() => useUpdateHabit())

    await act(async () => { await expect(hook.current.mutateAsync({ habitId: 'a', data: { title: 'Habit', isBadHabit: false, parentId: 'parent' } })).rejects.toBeDefined() })

    expect(harness.queryClient.getQueryData(habitKeys.list({}))).toEqual(before)
  })

  it.each(['single', 'bulk'] as const)('resolves an uncached profile before pinning an undated %s log', async (mode) => {
    const explicitDate = '2026-09-10'
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toBeUndefined()
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1')))
    harness.setRoute(bulkLogRoute, ({ body }) => Response.json({ results: bulkResults((body as { items: { habitId: string }[] }).items) }))
    const hook = await harness.renderHook(() => ({ log: useLogHabit(), bulkLog: useBulkLogHabits() }))

    await act(async () => {
      if (mode === 'single') await hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'log' })
      else await hook.current.bulkLog.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: explicitDate }])
    })

    const sent = harness.requests.find((request) => request.method === 'POST')!
    expect(sent.body).toEqual(mode === 'single' ? { date: '2026-09-12' } : { items: [{ habitId: 'habit-1', date: '2026-09-12' }, { habitId: 'habit-2', date: explicitDate }] })
    expect(harness.requests.filter((request) => request.path === API.profile.get)).toHaveLength(1)
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
  })

  it.each(['single', 'bulk'] as const)('omits an unknown account day when the profile cannot resolve for a %s log', async (mode) => {
    const profileError = new TypeError('Network request failed')
    vi.mocked(Sentry.captureException).mockClear()
    harness.setRoute(`GET ${API.profile.get}`, () => Promise.reject(profileError))
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1')))
    harness.setRoute(bulkLogRoute, ({ body }) => Response.json({ results: bulkResults((body as { items: { habitId: string }[] }).items) }))
    const hook = await harness.renderHook(() => ({ log: useLogHabit(), bulkLog: useBulkLogHabits() }))

    await act(async () => {
      if (mode === 'single') await hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'log' })
      else await hook.current.bulkLog.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }])
    })

    const sent = harness.requests.find((request) => request.method === 'POST')!
    expect(sent.body).toEqual(mode === 'single' ? {} : { items: [{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }] })
    expect(harness.requests.filter((request) => request.path === API.profile.get)).toHaveLength(1)
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(profileError)
  })

  it.each([
    { mode: 'single', profileOutcome: 'resolves' },
    { mode: 'bulk', profileOutcome: 'resolves' },
    { mode: 'single', profileOutcome: 'rejects' },
    { mode: 'bulk', profileOutcome: 'rejects' },
  ] as const)('stops an undated $mode log when its originating account changes before the profile $profileOutcome', async ({ mode, profileOutcome }) => {
    const profileA = createMockProfile({ timeZone: 'UTC' })
    const profileB = createMockProfile({ timeZone: 'Pacific/Kiritimati' })
    const profileGate = createGate()
    harness.setRoute(`GET ${API.profile.get}`, () => profileGate.promise.then(() => profileOutcome === 'resolves'
      ? Response.json(profileA) : Promise.reject(new TypeError('Network request failed'))))
    harness.setRoute(`POST ${API.habits.log('habit-1')}`, () => Response.json(makeLogResponse('log-1')))
    harness.setRoute(bulkLogRoute, ({ body }) => Response.json({ results: bulkResults((body as { items: { habitId: string }[] }).items) }))
    seedHabitList([makeHabit({ id: 'habit-1' })])
    const accountBHabits = [makeHabit({ id: 'account-b-habit' })]
    const hook = await harness.renderHook(() => ({ log: useLogHabit(), bulkLog: useBulkLogHabits() }))

    let pending!: Promise<unknown>
    await act(() => {
      pending = (mode === 'single'
        ? hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'log' })
        : hook.current.bulkLog.mutateAsync([{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }]))
        .catch((error: unknown) => error)
    })
    await vi.waitFor(() => expect(harness.requests.filter((request) => request.path === API.profile.get)).toHaveLength(1))
    await act(async () => {
      advanceAccountGeneration()
      setAccountId(null)
      await resetAccountQueries(harness.queryClient, 'signed-out')
      advanceAccountGeneration()
      setAccountId('account-b')
      await resetAccountQueries(harness.queryClient, 'signed-in')
      harness.queryClient.setQueryData(profileKeys.detail(), profileB)
      harness.queryClient.setQueryData(habitKeys.list({}), accountBHabits)
    })
    let outcome: unknown
    await act(async () => { profileGate.release(); outcome = await pending })

    expect(outcome).toEqual(new Error('Account changed'))
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toEqual(profileB)
    expect(harness.queryClient.getQueryData(habitKeys.list({}))).toEqual(accountBHabits)
    expect(harness.requests.map((request) => `${request.method} ${request.path}`)).toEqual([`GET ${API.profile.get}`])
    expect(getAll()).toEqual([])
    expect(useAppToastStore.getState().currentToast).toBeNull()
  })
})
