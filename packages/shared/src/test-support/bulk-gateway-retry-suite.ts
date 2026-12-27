import type { QueryClient } from '@tanstack/query-core'
import { describe, expect, it, vi, type Mock } from 'vitest'
import { createMockHabitScheduleItem, createMockProfile } from '../__tests__/factories'
import { habitKeys, profileKeys } from '../query'
import type { HabitScheduleItem } from '../types/habit'
import type { Profile } from '../types/profile'

import { normalizeHabits } from '../utils'

export interface BulkGatewayActions {
  confirmBulkLog: () => Promise<void>
  confirmBulkSkip: (toDate?: string) => Promise<void>
}

export interface BulkGatewayToastPayload {
  message?: string
  label?: string
  onAction?: () => void | Promise<void>
}

export interface BulkGatewayHarness {
  date: string
  getClient: () => QueryClient
  getActions: () => BulkGatewayActions
  getIds: () => string[]
  setIds: (ids: string[]) => void
  getSelected: () => Set<string>
  setSelected: (selected: Set<string>) => void
  getClearedAt: () => number | null
  rerenderOwner: () => unknown
  fetchMock: Mock<typeof fetch>
  toastMock: Mock<(toast: BulkGatewayToastPayload | string) => unknown>
  settleMock: Mock
  getDailyStreakMomentDate: () => string
  expectedRetryMessage: string
}

export function makeBulkGatewayIds(length = 10): string[] {
  return Array.from({ length }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
}

export function createBulkGatewayStateContainer(options: {
  date: string
  fetchMock: Mock<typeof fetch>
  toastMock: Mock<(toast: BulkGatewayToastPayload | string) => unknown>
  expectedRetryMessage: string
  getDailyStreakMomentDate: () => string
}) {
  const settle = vi.fn()
  let currentClient: QueryClient | undefined
  let currentActions: BulkGatewayActions | undefined
  const state = {
    date: options.date,
    settle,
    get client(): QueryClient {
      if (!currentClient) throw new Error('Bulk gateway client not initialized')
      return currentClient
    },
    set client(next: QueryClient) {
      currentClient = next
    },
    get actions(): BulkGatewayActions {
      if (!currentActions) throw new Error('Bulk gateway actions not initialized')
      return currentActions
    },
    set actions(next: BulkGatewayActions) {
      currentActions = next
    },
    ids: makeBulkGatewayIds(10),
    selected: new Set<string>(),
    clearedAt: null as number | null,
    buildUseBulkActionsInput() {
      return {
        selectedHabitIds: state.selected,
        selectedDateStr: state.date,
        completionReadOnly: false,
        habitsById: normalizeHabits(state.ids.map((id) => createMockHabitScheduleItem({ id }))),
        habitListRef: { current: { settleBulkHabitResolutions: settle } },
        onSuccess: () => {
          state.selected = new Set()
          state.clearedAt = Date.now()
        },
        onPartialFailure: (failed: string[]) => {
          state.selected = new Set(failed)
        },
      }
    },
    seedFreshClient(createClient: () => QueryClient) {
      vi.setSystemTime(new Date(`${state.date}T12:00:00Z`))
      state.ids = makeBulkGatewayIds(10)
      state.clearedAt = null
      options.fetchMock.mockReset()
      options.toastMock.mockReset()
      settle.mockReset()
      vi.stubGlobal('fetch', options.fetchMock)
      state.client = createClient()
      state.client.setQueryData(habitKeys.list({}), state.ids.map((id) => createMockHabitScheduleItem({ id })))
      state.client.setQueryData(profileKeys.detail(), createMockProfile())
      state.selected = new Set(state.ids)
      return state.client
    },
    teardown() {
      state.client.clear()
      vi.unstubAllGlobals()
      vi.useRealTimers()
    },
    createHarness(rerenderOwner: () => unknown): BulkGatewayHarness {
      return {
        date: state.date,
        getClient: () => state.client,
        getActions: () => state.actions,
        getIds: () => state.ids,
        setIds: (next) => { state.ids = next },
        getSelected: () => state.selected,
        setSelected: (next) => { state.selected = next },
        getClearedAt: () => state.clearedAt,
        rerenderOwner,
        fetchMock: options.fetchMock,
        toastMock: options.toastMock,
        settleMock: settle,
        getDailyStreakMomentDate: options.getDailyStreakMomentDate,
        expectedRetryMessage: options.expectedRetryMessage,
      }
    },
  }
  return state
}

type TestAct = {
  (callback: () => Promise<void>): unknown
  (callback: () => void): unknown
}

function lastToastPayload(h: BulkGatewayHarness): BulkGatewayToastPayload | undefined {
  const arg = h.toastMock.mock.calls.at(-1)?.[0]
  return typeof arg === 'object' ? arg : undefined
}

export function describeSharedBulkGatewayScenarios(
  getHarness: () => BulkGatewayHarness,
  actFn: TestAct,
): void {
  it.each((['log', 'skip'] as const).flatMap((mode) => (['toast', 'toolbar'] as const).map((recovery) => ({ mode, recovery }))))(
    'retries only the original uncertain middle $mode chunk through $recovery',
    async ({ mode, recovery }) => {
      const h = getHarness()
      const nextIds = Array.from({ length: 205 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
      h.setIds(nextIds)
      h.setSelected(new Set(nextIds))
      h.getClient().setQueryData(habitKeys.list({}), nextIds.map((id) => createMockHabitScheduleItem({ id })))
      await h.rerenderOwner()
      const replay = new Map<string, object>()
      const requests: { key: string; body: string }[] = []
      let committed = 0
      let unavailable = true
      h.fetchMock.mockImplementation((_url, init) => {
        const key = new Headers(init?.headers).get('Idempotency-Key')
        if (!key || typeof init?.body !== 'string') throw new Error('Missing bulk request identity')
        requests.push({ key, body: init.body })
        const { items } = JSON.parse(init.body) as { items: { habitId: string; date: string }[] }
        if (!replay.has(key)) {
          committed += items.length
          replay.set(key, {
            results: items.map(({ habitId }, index) => ({
              index,
              status: 'Success',
              habitId,
              error: null,
              errorCode: null,
              ...(mode === 'log' ? { logId: habitId } : {}),
            })),
          })
        }
        return Promise.resolve(
          unavailable && items[0]?.habitId === nextIds[100]
            ? new Response(null, { status: 502 })
            : Response.json(replay.get(key)),
        )
      })
      await actFn(async () => {
        await (mode === 'log' ? h.getActions().confirmBulkLog() : h.getActions().confirmBulkSkip())
      })
      expect(h.getSelected()).toEqual(new Set(nextIds.slice(100, 200)))
      const middle = requests.find((request) => (JSON.parse(request.body) as { items: { habitId: string }[] }).items[0]?.habitId === nextIds[100])!
      const retry = lastToastPayload(h)?.onAction as () => Promise<void>
      unavailable = false
      if (recovery === 'toolbar') {
        h.setSelected(new Set([nextIds[100]!]))
        await h.rerenderOwner()
      }
      await actFn(async () => {
        if (recovery === 'toast') await retry()
        else await (mode === 'log' ? h.getActions().confirmBulkLog() : h.getActions().confirmBulkSkip())
      })
      expect(requests.at(-1)).toEqual(middle)
      expect(requests.filter((request) => request.key !== middle.key)).toHaveLength(2)
      expect(committed).toBe(205)
      expect(h.getSelected().size).toBe(0)
    },
  )

  it.each(['log', 'skip'].flatMap((mode) => [502, 503, 504, 'network'].map((failure) => ({ mode, failure }))))(
    'retains selection and replays the same $mode chunk after $failure',
    async ({ mode, failure }) => {
      const h = getHarness()
      const ids = h.getIds()
      const previousRows = h.getClient().getQueryData(habitKeys.list({}))
      const replay = new Map<string, object>()
      let committed = 0
      let unavailable = true
      const requests: { key: string | null; body: string }[] = []
      h.fetchMock.mockImplementation((_url, init) => {
        const key = new Headers(init?.headers).get('Idempotency-Key')
        if (typeof init?.body !== 'string') throw new Error('Missing bulk body')
        const body = init.body
        requests.push({ key, body })
        const identity = key ?? `unkeyed-${requests.length}`
        if (!replay.has(identity)) {
          committed += ids.length
          replay.set(identity, {
            results: ids.map((habitId, index) => ({
              index,
              status: 'Success',
              habitId,
              error: null,
              errorCode: null,
              ...(mode === 'log' ? { logId: habitId } : {}),
            })),
            ...(mode === 'log' ? { previousStreak: 0, currentStreak: 1 } : {}),
          })
        }
        if (unavailable && failure === 'network') return Promise.reject(new TypeError('Failed to fetch'))
        return Promise.resolve(unavailable ? new Response(null, { status: Number(failure) }) : Response.json(replay.get(identity)))
      })
      await actFn(async () => {
        await (mode === 'log' ? h.getActions().confirmBulkLog() : h.getActions().confirmBulkSkip())
      })
      expect(h.getSelected()).toEqual(new Set(ids))
      expect(h.settleMock).not.toHaveBeenCalled()
      expect(h.getClient().getQueryData(habitKeys.list({}))).toEqual(previousRows)
      const retry = lastToastPayload(h)?.onAction as () => Promise<void>
      expect(retry).toBeTypeOf('function')
      expect(lastToastPayload(h)?.message).toBe(h.expectedRetryMessage)
      expect(requests[0]?.key).toBeTruthy()
      unavailable = false
      await actFn(async () => {
        await retry()
      })
      expect(requests.every((request) => request.key === requests[0]?.key && request.body === requests[0].body)).toBe(true)
      expect(committed).toBe(10)
      expect(h.getSelected().size).toBe(0)
      expect(h.settleMock).toHaveBeenCalledOnce()
    },
  )

  it('replays a failed move with the same toDate and key, and uses a new key without toDate when switched to next occurrence', async () => {
    const h = getHarness()
    const requests: { key: string | null; items: { habitId: string; date: string; toDate?: string; skipId?: string }[] }[] = []
    let failNetwork = true
    h.fetchMock.mockImplementation((_url, init) => {
      const key = new Headers(init?.headers).get('Idempotency-Key')
      if (typeof init?.body !== 'string') throw new Error('Missing bulk body')
      const { items } = JSON.parse(init.body) as { items: { habitId: string; date: string; toDate?: string; skipId?: string }[] }
      requests.push({ key, items })
      if (failNetwork) return Promise.reject(new TypeError('Failed to fetch'))
      return Promise.resolve(
        Response.json({
          results: items.map(({ habitId }, index) => ({
            index,
            status: 'Success',
            habitId,
            error: null,
            errorCode: null,
          })),
        }),
      )
    })

    await actFn(async () => {
      await h.getActions().confirmBulkSkip('2026-09-14')
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]?.items.every((item) => item.toDate === '2026-09-14' && Boolean(item.skipId))).toBe(true)

    const retryMove = lastToastPayload(h)?.onAction as () => Promise<void>
    await actFn(async () => {
      await retryMove()
    })
    expect(requests).toHaveLength(2)
    expect(requests[1]).toEqual(requests[0])

    failNetwork = false
    await actFn(async () => {
      await h.getActions().confirmBulkSkip()
    })
    expect(requests).toHaveLength(3)
    expect(requests[2]?.key).toBeTruthy()
    expect(requests[2]?.key).not.toBe(requests[0]?.key)
    expect(requests[2]?.items.every((item) => item.toDate === undefined && Boolean(item.skipId))).toBe(true)
    expect(requests[2]?.items[0]?.skipId).not.toBe(requests[0]?.items[0]?.skipId)
    expect(h.getSelected().size).toBe(0)
  })
}

export function describeBulkSettlementTimingSuite(
  getHarness: () => BulkGatewayHarness,
  actFn: TestAct,
): void {
  describe('bulk response settlement timing', () => {
    it.each(['log', 'skip'] as const)('clears ten %s rows at the response while profile work continues', async (mode) => {
      const h = getHarness()
      const ids = h.getIds()
      const client = h.getClient()
      vi.useFakeTimers()
      const startedAt = Date.now()
      let profileFinished = false
      h.fetchMock.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120))
        return Response.json({
          results: ids.map((habitId, index) => ({
            index,
            status: 'Success',
            habitId,
            error: null,
            errorCode: null,
            ...(mode === 'log' ? { logId: habitId } : {}),
          })),
          ...(mode === 'log' ? { previousStreak: 0, currentStreak: 1 } : {}),
        })
      })
      vi.spyOn(client, 'invalidateQueries').mockImplementation(async (filters) => {
        if (filters?.queryKey?.[0] === profileKeys.all[0]) {
          await new Promise((resolve) => setTimeout(resolve, 5000))
          client.setQueryData(profileKeys.detail(), createMockProfile({ totalXp: 200, currentStreak: 1 }))
          profileFinished = true
        }
      })
      let pending!: Promise<void>
      await actFn(() => {
        pending = mode === 'log' ? h.getActions().confirmBulkLog() : h.getActions().confirmBulkSkip()
      })
      await actFn(async () => {
        await vi.advanceTimersByTimeAsync(120)
      })
      const selectedAtResponse = h.getSelected().size
      if (mode === 'log') {
        expect(client.getQueryData<HabitScheduleItem[]>(habitKeys.list({}))?.every((habit) => habit.isCompleted)).toBe(true)
      }
      expect(profileFinished).toBe(false)
      await actFn(async () => {
        await vi.advanceTimersByTimeAsync(5000)
        await pending
      })
      expect(profileFinished).toBe(true)
      expect(client.getQueryData<Profile>(profileKeys.detail())?.totalXp).toBe(200)
      if (mode === 'log') expect(h.getDailyStreakMomentDate()).toBe(h.date)
      const clearedAt = h.getClearedAt()
      expect(clearedAt === null ? null : clearedAt - startedAt).toBe(120)
      expect(selectedAtResponse).toBe(0)
      expect(h.settleMock).toHaveBeenCalledOnce()
    })
  })
}
