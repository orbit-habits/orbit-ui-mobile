import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryObserver } from '@tanstack/react-query'
import { createMockProfile, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { API } from '@orbit/shared/api'
import { gamificationKeys, goalKeys, habitKeys, profileKeys, resetAccountQueries, tagKeys } from '@orbit/shared/query'
import { getAccountDay } from '@orbit/shared/utils'
import { createGate, installHabitHookHarness, makeHabit, makeLogResponse, setOnline } from '@/__tests__/support/habit-hook-harness'
import { useBulkCreateHabits } from '@/hooks/use-bulk-create-habits'
import { useBulkDeleteHabits } from '@/hooks/use-bulk-delete-habits'
import { useBulkLogHabits } from '@/hooks/use-bulk-log-habits'
import { useBulkMoveHabitParent } from '@/hooks/use-bulk-move-habit-parent'
import { useBulkSkipHabits } from '@/hooks/use-bulk-skip-habits'
import { useCreateHabit } from '@/hooks/use-create-habit'
import { useCreateSubHabit } from '@/hooks/use-create-sub-habit'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useDuplicateHabit } from '@/hooks/use-duplicate-habit'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { useMoveHabitParent } from '@/hooks/use-move-habit-parent'
import { useReorderHabits } from '@/hooks/use-reorder-habits'
import { useRestoreHabit } from '@/hooks/use-restore-habit'
import { useUpdateChecklist } from '@/hooks/use-update-checklist'
import { useUpdateHabit } from '@/hooks/use-update-habit'
import { fetchProfile } from '@/hooks/use-profile'
import { setAccountId } from '@/lib/account-scope'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll } from '@/lib/offline-queue'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { useAppToastStore } from '@/stores/app-toast-store'

const harness = installHabitHookHarness()

const sent = () => harness.requests.map((request) => `${request.method} ${request.path}`)
const writes = () => harness.requests.filter((request) => request.method !== 'GET').map((request) => [`${request.method} ${request.path}`, request.body])
const reply = (body: unknown) => body === undefined ? new Response(null, { status: 204 }) : Response.json(body)
const cacheState = () => harness.queryClient.getQueryCache().getAll().map((query) => [query.queryKey, query.state])
const invalidatedKeys = () => harness.queryClient.getQueryCache().getAll().filter((query) => query.state.isInvalidated).map((query) => query.queryKey)
const bulkRow = { index: 0, status: 'Success', habitId: 'habit-1', error: null }
const logRoute = `POST ${API.habits.log('habit-1')}`
const bulkLogResponse = { results: [{ ...bulkRow, logId: 'log-1' }] }

const renderLogs = () => harness.renderHook(() => ({ single: useLogHabit(), bulk: useBulkLogHabits() }))

describe('mobile habit hooks retrospective refresh and queued parent batches', () => {
  it.each(['log', 'unlog', 'skip', 'delete', 'restore', 'bulk log', 'bulk skip', 'bulk delete'] as const)('invalidates the cached month retrospective after %s', async (operation) => {
    const month = habitKeys.retrospective('month')
    const week = habitKeys.retrospective('week')
    const trends = habitKeys.trends('week')
    const retrospective = { period: 'month', metrics: createMockRetrospectiveMetrics({ periodDays: 30 }),
      narrative: { highlights: '', missed: '', trends: '', suggestion: '' }, fromCache: false }
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    harness.queryClient.setQueryData(tagKeys.lists(), [])
    harness.queryClient.setQueryData(trends, [])
    harness.queryClient.setQueryData(month, retrospective)
    harness.queryClient.setQueryData(week, retrospective)
    const heldRead = createGate()
    let monthReads = 0
    const unsubscribe = new QueryObserver(harness.queryClient, {
      queryKey: month, staleTime: Infinity, queryFn: () => { monthReads += 1; return heldRead.promise.then(() => retrospective) },
    }).subscribe(() => {})
    harness.setRoute(logRoute, () => reply(makeLogResponse('log-1')))
    harness.setRoute(`POST ${API.habits.skip('habit-1')}`, () => reply(undefined))
    harness.setRoute(`DELETE ${API.habits.delete('habit-1')}`, () => reply(undefined))
    harness.setRoute(`POST ${API.habits.restore('habit-1')}`, () => reply(undefined))
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => reply(bulkLogResponse))
    harness.setRoute(`POST ${API.habits.bulkSkip}`, () => reply({ results: [bulkRow] }))
    harness.setRoute(`DELETE ${API.habits.bulk}`, () => reply({ results: [bulkRow] }))
    const hook = await harness.renderHook(() => ({
      log: useLogHabit(), skip: useSkipHabit(), remove: useDeleteHabit(), restore: useRestoreHabit(),
      bulkLog: useBulkLogHabits(), bulkSkip: useBulkSkipHabits(), bulkDelete: useBulkDeleteHabits(),
    }))
    const run: Record<typeof operation, () => Promise<unknown>> = {
      log: () => hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'log' }),
      unlog: () => hook.current.log.mutateAsync({ habitId: 'habit-1', intent: 'unlog' }),
      skip: () => hook.current.skip.mutateAsync({ habitId: 'habit-1' }),
      delete: () => hook.current.remove.mutateAsync('habit-1'),
      restore: () => hook.current.restore.mutateAsync('habit-1'),
      'bulk log': () => hook.current.bulkLog.mutateAsync([{ habitId: 'habit-1' }]),
      'bulk skip': () => hook.current.bulkSkip.mutateAsync([{ habitId: 'habit-1' }]),
      'bulk delete': () => hook.current.bulkDelete.mutateAsync(['habit-1']),
    }
    expect(invalidatedKeys()).toEqual([])

    await act(async () => { await run[operation]() })

    expect(writes()).toHaveLength(1)
    expect(new Set(invalidatedKeys())).toEqual(new Set([profileKeys.detail(), month, week, ...(operation === 'restore' ? [trends] : [])]))
    expect(monthReads).toBeGreaterThan(0)
    expect(harness.queryClient.getQueryData(month)).toEqual(retrospective)
    await act(() => { heldRead.release() })
    unsubscribe()
  })

  it.each(['log', 'skip'] as const)('queues bulk %s with no parent settlement metadata', async (mode) => {
    setOnline(false)
    const hook = await harness.renderHook(() => ({ log: useBulkLogHabits(), skip: useBulkSkipHabits() }))
    const items = [{ habitId: 'parent', date: '2026-09-12' }]
    const expectedItems = mode === 'log' ? items : items.map((item) => ({ ...item, skipId: expect.any(String) }))

    await act(async () => { await hook.current[mode].mutateAsync(items) })

    expect(getAll()).toEqual([expect.objectContaining({ type: mode === 'log' ? 'bulkLogHabits' : 'bulkSkipHabits', payload: { items: expectedItems } })])
    expect(getAll()[0]!.parentPromptContinuation).toBeUndefined()
  })

  it.each(['log', 'skip'] as const)('persists the remaining selected ancestors with a queued parent %s batch', async (mode) => {
    setOnline(false)
    const hook = await harness.renderHook(() => ({ log: useBulkLogHabits(), skip: useBulkSkipHabits() }))
    const items = [{ habitId: 'parent', date: '2026-09-12' }]
    const expectedItems = mode === 'log' ? items : items.map((item) => ({ ...item, skipId: expect.any(String) }))
    const parentPromptContinuation = [{ habitId: 'root', date: '2026-09-12', mode: mode === 'log' ? 'skip' as const : 'log' as const }]

    await act(async () => { await hook.current[mode].mutateAsync({ items, parentPromptContinuation }) })

    expect(getAll()).toEqual([expect.objectContaining({ parentPromptContinuation, payload: { items: expectedItems } })])
  })

  it.each(['log', 'skip', 'delete'] as const)('restores the cached list when a bulk %s mutation fails after its optimistic write', async (operation) => {
    const list = [makeHabit({ id: 'habit-1', dueDate: '2026-09-12' })]
    const cachedList = () => harness.queryClient.getQueryData(habitKeys.list({}))
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    harness.queryClient.setQueryData(habitKeys.list({}), list)
    const held = createGate()
    const answer = () => held.promise.then(() => reply(bulkLogResponse))
    harness.setRoute(`POST ${API.habits.bulkLog}`, answer)
    harness.setRoute(`POST ${API.habits.bulkSkip}`, answer)
    harness.setRoute(`DELETE ${API.habits.bulk}`, answer)
    const failure = new Error('Mutation failed')
    harness.queryClient.getMutationCache().config.onSuccess = () => { throw failure }
    const hook = await harness.renderHook(() => ({ log: useBulkLogHabits(), skip: useBulkSkipHabits(), delete: useBulkDeleteHabits() }))
    let pending!: Promise<unknown>

    await act(() => {
      pending = (operation === 'delete' ? hook.current.delete.mutateAsync(['habit-1']) : hook.current[operation].mutateAsync([{ habitId: 'habit-1' }]))
        .catch((error: unknown) => error)
    })
    await vi.waitFor(() => expect(writes()).toHaveLength(1))
    expect(cachedList()).not.toEqual(list)
    await act(async () => { held.release(); expect(await pending).toBe(failure) })

    expect(cachedList()).toEqual(list)
  })
})

describe('mobile habit hooks account day of a queued log', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-09-12T23:00:00Z'))
    vi.stubEnv('TZ', 'Pacific/Kiritimati')
    expect(getAccountDay(new Date())).toBe('2026-09-13')
  })

  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

  const deviceReportsOffline = async () => {
    const { default: netInfo } = await import('@react-native-community/netinfo')
    vi.spyOn(netInfo, 'fetch').mockResolvedValue({ isConnected: false, isInternetReachable: false } as Awaited<ReturnType<typeof netInfo.fetch>>)
  }
  const mixedItems = [{ habitId: 'habit-1' }, { habitId: 'habit-2', date: '2026-09-10' }]

  it.each(['single', 'bulk'] as const)('keeps the known account day pinned when an offline %s log executes the next day', async (mode) => {
    setOnline(false)
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    harness.setRoute(logRoute, () => reply(makeLogResponse('log-1')))
    harness.setRoute(`POST ${API.habits.bulkLog}`, () => reply(bulkLogResponse))
    const hook = await renderLogs()

    await act(async () => {
      if (mode === 'single') await hook.current.single.mutateAsync({ habitId: 'habit-1', intent: 'log' })
      else await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }])
    })
    expect(harness.requests).toEqual([])
    expect(getAll()).toHaveLength(1)
    if (mode === 'single') expect(getAll()[0]!.dedupeKey).toBe('habit-toggle:habit-1:2026-09-12')

    vi.setSystemTime(new Date('2026-09-13T23:00:00Z'))
    harness.queryClient.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
    setOnline(true)
    await act(async () => { await flushQueuedMutations() })

    expect(writes()).toEqual([mode === 'single' ? [logRoute, { date: '2026-09-12' }]
      : [`POST ${API.habits.bulkLog}`, { items: [{ habitId: 'habit-1', date: '2026-09-12' }] }]])
  })

  it.each(['single', 'bulk'] as const)('admits an undated %s log to the queue after reconnect with an already-paused profile', async (mode) => {
    harness.queryClient.setDefaultOptions({ queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } })
    setOnline(false)
    await deviceReportsOffline()
    const hook = await renderLogs()
    const profileObserver = new QueryObserver(harness.queryClient, { queryKey: profileKeys.detail(), queryFn: fetchProfile })
    const unsubscribe = profileObserver.subscribe(() => {})
    let pending!: Promise<unknown>
    await act(() => {
      pending = mode === 'single' ? hook.current.single.mutateAsync({ habitId: 'habit-1', intent: 'log' }) : hook.current.bulk.mutateAsync(mixedItems)
    })
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toBeUndefined()
    expect(profileObserver.getCurrentResult().fetchStatus).toBe('paused')
    await vi.waitFor(async () => { await act(async () => {}); expect(hook.current[mode].isPaused).toBe(true) })
    expect(getAll()).toEqual([])
    expect(harness.requests).toEqual([])

    await act(async () => { setOnline(true); await pending })

    expect(getAll()).toHaveLength(1)
    expect(getAll()[0]!.payload).toEqual(mode === 'single' ? {} : { items: mixedItems })
    if (mode === 'single') expect(getAll()[0]!.dedupeKey).toBe('habit-toggle:habit-1:2026-09-13')
    await vi.waitFor(() => expect(profileObserver.getCurrentResult().fetchStatus).toBe('idle'))
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
    await vi.waitFor(async () => { await act(async () => {}); expect(hook.current[mode].isSuccess).toBe(true) })
    unsubscribe()
  })

  it.each(['single', 'bulk'] as const)('omits an unknown account day without requesting a profile for an offline %s log', async (mode) => {
    setOnline(false)
    const hook = await renderLogs()

    await act(async () => {
      if (mode === 'single') await hook.current.single.mutateAsync({ habitId: 'habit-1', intent: 'log' })
      else await hook.current.bulk.mutateAsync(mixedItems)
    })

    expect(getAll()).toHaveLength(1)
    expect(getAll()[0]!.payload).toEqual(mode === 'single' ? {} : { items: mixedItems })
    expect(harness.requests).toEqual([])
  })

  it.each(['single', 'bulk'] as const)('resolves the account day independently of a fetching profile for an undated %s log', async (mode) => {
    const firstRead = createGate()
    let profileReads = 0
    harness.setRoute(`GET ${API.profile.get}`, () => {
      const response = () => reply(createMockProfile({ timeZone: 'UTC' }))
      profileReads += 1
      return profileReads === 1 ? firstRead.promise.then(response) : response()
    })
    await deviceReportsOffline()
    const hook = await renderLogs()
    const profileObserver = new QueryObserver(harness.queryClient, { queryKey: profileKeys.detail(), queryFn: fetchProfile })
    const unsubscribe = profileObserver.subscribe(() => {})
    expect(profileObserver.getCurrentResult().fetchStatus).toBe('fetching')

    await act(async () => {
      if (mode === 'single') await hook.current.single.mutateAsync({ habitId: 'habit-1', intent: 'log' })
      else await hook.current.bulk.mutateAsync([{ habitId: 'habit-1' }])
    })

    expect(getAll()).toHaveLength(1)
    expect(getAll()[0]!.payload).toEqual(mode === 'single' ? { date: '2026-09-12' } : { items: [{ habitId: 'habit-1', date: '2026-09-12' }] })
    expect(harness.queryClient.getQueryData(profileKeys.detail())).toMatchObject({ timeZone: 'UTC' })
    expect(sent()).toEqual([`GET ${API.profile.get}`, `GET ${API.profile.get}`])
    await act(() => { firstRead.release() })
    unsubscribe()
  })
})

type Write = { mutateAsync: (input: unknown, options: { onSuccess: () => void }) => Promise<unknown> }

describe('pending habit writes across account replacement', () => {
  const moved = '22222222-2222-4222-8222-222222222222'
  const scenarios: { name: string; useWrite: () => unknown; input: () => unknown; route: string; response?: unknown }[] = [
    { name: 'log', useWrite: useLogHabit, input: () => ({ habitId: 'habit-1', intent: 'log', date: '2026-09-12' }), route: logRoute, response: { logId: 'server-log', isFirstCompletionToday: true, currentStreak: 3 } },
    { name: 'skip', useWrite: useSkipHabit, input: () => ({ habitId: 'habit-1', date: '2026-09-12' }), route: `POST ${API.habits.skip('habit-1')}` },
    { name: 'update', useWrite: useUpdateHabit, input: () => ({ habitId: 'habit-1', data: { title: 'Updated', isBadHabit: false } }), route: `PUT ${API.habits.update('habit-1')}` },
    { name: 'bulk delete', useWrite: useBulkDeleteHabits, input: () => ['habit-1'], route: `DELETE ${API.habits.bulk}`, response: { results: [bulkRow] } },
    { name: 'bulk log', useWrite: useBulkLogHabits, input: () => [{ habitId: 'habit-1', date: '2026-09-12' }], route: `POST ${API.habits.bulkLog}`, response: bulkLogResponse },
    { name: 'bulk skip', useWrite: useBulkSkipHabits, input: () => [{ habitId: 'habit-1', date: '2026-09-12' }], route: `POST ${API.habits.bulkSkip}`, response: { results: [bulkRow] } },
    { name: 'create', useWrite: useCreateHabit, input: () => ({ title: 'Created' }), route: `POST ${API.habits.create}`, response: { id: 'server-habit' } },
    { name: 'delete', useWrite: useDeleteHabit, input: () => 'habit-1', route: `DELETE ${API.habits.delete('habit-1')}` },
    { name: 'restore', useWrite: useRestoreHabit, input: () => 'habit-1', route: `POST ${API.habits.restore('habit-1')}` },
    { name: 'reorder', useWrite: useReorderHabits, input: () => ({ positions: [{ habitId: 'habit-1', position: 0 }] }), route: `PUT ${API.habits.reorder}` },
    { name: 'duplicate', useWrite: useDuplicateHabit, input: () => 'habit-1', route: `POST ${API.habits.duplicate('habit-1')}` },
    { name: 'checklist', useWrite: useUpdateChecklist, input: () => ({ habitId: 'habit-1', items: [] }), route: `PUT ${API.habits.checklist('habit-1')}` },
    { name: 'sub-habit', useWrite: useCreateSubHabit, input: () => ({ parentId: 'habit-1', data: { title: 'Child' } }), route: `POST ${API.habits.subHabits('habit-1')}` },
    { name: 'move parent', useWrite: useMoveHabitParent, input: () => ({ habitId: 'habit-1', data: { parentId: null } }), route: `PUT ${API.habits.parent('habit-1')}` },
    { name: 'bulk create', useWrite: useBulkCreateHabits, input: () => ({ habits: [{ title: 'Created' }] }), route: `POST ${API.habits.bulk}`, response: { results: [] } },
    { name: 'bulk move', useWrite: useBulkMoveHabitParent, input: () => ({ habitIds: ['habit-1'], parentId: null }), route: `POST ${API.habits.bulkParent}`, response: { results: [{ index: 0, status: 'Success', habitId: moved }] } },
  ]

  async function replaceAccount() {
    advanceAccountGeneration()
    setAccountId(null)
    await resetAccountQueries(harness.queryClient, 'signed-out')
    advanceAccountGeneration()
    setAccountId('account-b')
    await resetAccountQueries(harness.queryClient, 'signed-in')
  }

  async function settleAfterReplacement({ useWrite, input, route, response }: (typeof scenarios)[number], rejected: boolean) {
    const client = harness.queryClient
    client.setQueryData(habitKeys.list({}), [makeHabit({ id: 'habit-1', title: 'Private account A' })])
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
    const gate = createGate()
    harness.setRoute(route, () => gate.promise.then(() => rejected ? Response.json({ error: 'Server rejected write' }, { status: 400 }) : reply(response)))
    const hook = await harness.renderHook(() => useWrite() as Write)
    const completed = vi.fn()
    let pending!: Promise<unknown>
    await act(() => { pending = hook.current.mutateAsync(input(), { onSuccess: completed }).then((value) => ({ value }), (error: unknown) => ({ error })) })
    await vi.waitFor(() => expect(sent()).toEqual([route]))
    const mutation = client.getMutationCache().getAll()[0]!
    const replacement = [makeHabit({ id: 'account-b-habit', title: 'Private account B' })]
    await act(async () => { await replaceAccount() })
    client.setQueryData(habitKeys.list({}), replacement)
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'Pacific/Kiritimati' }))
    for (const key of [habitKeys.count(), habitKeys.detail('habit-1'), habitKeys.calendar('2026-09-12', '2026-09-12'),
      habitKeys.summary('2026-09-12', '2026-09-12'), habitKeys.retrospective('month'), goalKeys.lists(), gamificationKeys.profile()]) client.setQueryData(key, { owner: 'account-b' })
    let countReads = 0
    const unsubscribe = new QueryObserver(client, { queryKey: habitKeys.count(), staleTime: Infinity, queryFn: () => { countReads += 1; return 1 } }).subscribe(() => {})
    const before = cacheState()
    useAppToastStore.setState({ currentToast: null, queue: [] })

    let outcome: unknown
    await act(async () => { gate.release(); outcome = await pending })

    expect(client.getQueryData(habitKeys.list({}))).toEqual(replacement)
    expect(cacheState()).toEqual(before)
    expect(countReads).toBe(0)
    expect(sent()).toEqual([route])
    expect(getAll()).toEqual([])
    expect(completed).not.toHaveBeenCalled()
    expect(useAppToastStore.getState().currentToast).toBeNull()
    unsubscribe()
    return { outcome, mutation }
  }

  it.each(scenarios)('keeps a resolved $name write successful and leaves the replacement cache untouched', async (scenario) => {
    const { name, response } = scenario
    const { mutation } = await settleAfterReplacement(scenario, false)

    expect(mutation.state.status).toBe('success')
    if (name === 'log' || name === 'update') expect(mutation.state.data).toEqual(response)
    if (name === 'skip') expect(mutation.state.data).toEqual({ skipId: '11111111-1111-4111-8111-111111111111', outcome: response })
    if (name === 'bulk delete' || name === 'bulk log') expect(mutation.state.data).toMatchObject(response as object)
  })

  it.each(scenarios.slice(0, 5))('preserves the real $name caller contract and suppresses stale callbacks after account replacement', async (scenario) => {
    const { outcome } = await settleAfterReplacement(scenario, false)

    if (scenario.name === 'update' || scenario.name === 'skip') expect(outcome).toEqual({ error: new Error('Account changed') })
    else expect(outcome).toHaveProperty('value')
    if (scenario.name === 'log') expect(outcome).toEqual({ value: scenario.response })
  })

  it.each(scenarios)('keeps a failed $name write out of the replacement cache', async (scenario) => {
    await settleAfterReplacement(scenario, true)
  })

  it('stops later bulk delete requests after account replacement while returning completed writes', async () => {
    const gate = createGate()
    harness.setRoute(`DELETE ${API.habits.bulk}`, ({ body }) => gate.promise.then(() => Response.json({
      results: (body as { habitIds: string[] }).habitIds.map((habitId, index) => ({ index, status: 'Success', habitId, error: null })),
    })))
    const hook = await harness.renderHook(() => useBulkDeleteHabits())
    const ids = Array.from({ length: 101 }, (_, index) => `habit-${index}`)
    let pending!: ReturnType<typeof hook.current.mutateAsync>
    await act(() => { pending = hook.current.mutateAsync(ids) })
    await vi.waitFor(() => expect(harness.requests).toHaveLength(1))
    setAccountId('account-b')
    advanceAccountGeneration()

    let outcome!: Awaited<typeof pending>
    await act(async () => { gate.release(); outcome = await pending })

    expect(harness.requests).toHaveLength(1)
    expect(outcome.results.map((result) => result.habitId)).toEqual(ids.slice(0, 100))
  })
})
