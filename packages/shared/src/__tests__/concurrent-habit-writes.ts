import type { QueryClient } from '@tanstack/query-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '../api'
import { habitKeys, profileKeys } from '../query'
import type { HabitScheduleItem } from '../types/habit'
import { buildChildrenIndex, createHabitVisibilityHelpers, normalizeHabits } from '../utils'
import { createMockHabitScheduleItem, createMockProfile } from './factories'

const DAY = '2026-09-12'
export const DAY_FILTERS = { dateFrom: DAY, dateTo: DAY, includeOverdue: true }
const LIST_KEY = habitKeys.list({ ...DAY_FILTERS, completeDay: true })

type HabitWrite = 'log' | 'skip' | 'bulkLog' | 'bulkSkip' | 'remove'

export interface HabitWritePlatform {
  getClient: () => QueryClient
  /** Mounts the real hooks with `DAY_FILTERS` and returns one caller for each write. */
  mount: () => Promise<Record<HabitWrite, (id: string) => Promise<unknown>> & { refetch: () => Promise<unknown>; unmount: () => void }>
  act: (action: () => Promise<void>) => Promise<void>
  getCelebration: () => unknown
}

/** A server that applies a write after its delay, and answers a list 80 ms after the request with the writes it has then. */
export async function startHabitWrites(platform: HabitWritePlatform, ids: string, delays: Record<string, number>, failing = '') {
  const completed = new Set<string>()
  const gone = new Set<string>()
  const server = { listReads: 0, items: () => [...ids].filter((id) => !gone.has(id)).map((id) => createMockHabitScheduleItem({
    id, dueDate: DAY, scheduledDates: [DAY], isCompleted: completed.has(id), isLoggedInRange: completed.has(id),
    instances: [{ date: DAY, status: completed.has(id) ? 'Completed' : 'Pending', logId: completed.has(id) ? `log-${id}` : null }],
  })) }
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, 'https://orbit.test')
    if (pathname === API.habits.list) {
      server.listReads += 1
      await wait(80)
      const items = server.items()
      return Response.json({ items, page: 1, pageSize: 50, totalCount: items.length, totalPages: 1 })
    }
    const isBulk = pathname === API.habits.bulkSkip || pathname === API.habits.bulkLog
    const id = isBulk ? (JSON.parse(init?.body as string) as { items: [{ habitId: string }] }).items[0].habitId : pathname.split('/')[3]
    if (!id || !(id in delays)) return Response.json({})
    await wait(delays[id]!)
    if (id === failing) return Response.json({ error: 'failed' }, { status: 400 })
    const isLog = pathname.endsWith('/log') || pathname === API.habits.bulkLog
    ;(isLog ? completed : gone).add(id)
    if (isBulk) return Response.json({ results: [{ index: 0, status: 'Success', habitId: id, logId: isLog ? `log-${id}` : null, error: null }] })
    return isLog ? Response.json({ logId: `log-${id}`, isFirstCompletionToday: false, currentStreak: 1 }) : new Response(null, { status: 204 })
  })
  const client = platform.getClient()
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
  client.setQueryData(LIST_KEY, server.items())
  client.setQueryData(habitKeys.listTotalCount(DAY_FILTERS), ids.length)
  const readVisible = () => {
    const habitsById = normalizeHabits(client.getQueryData<HabitScheduleItem[]>(LIST_KEY) ?? [])
    const { hasVisibleContent } = createHabitVisibilityHelpers({ habitsById, childrenByParent: buildChildrenIndex(habitsById),
      selectedDate: DAY, searchQuery: '', showCompleted: false, recentlyCompletedIds: new Set() })
    return [...habitsById.values()].filter(hasVisibleContent).map(({ id }) => id).join('')
  }
  const seen = [readVisible()]
  client.getQueryCache().subscribe(() => { if (readVisible() !== seen.at(-1)) seen.push(readVisible()) })
  const hooks = await platform.mount()
  return {
    server, seen, hooks, readList: () => client.getQueryData(LIST_KEY),
    advance: (ms: number) => platform.act(async () => { await vi.advanceTimersByTimeAsync(ms) }),
    write: (kind: HabitWrite, id: string) => platform.act(async () => { void hooks[kind](id).then(hooks.refetch).catch(() => {}) }),
  }
}

export function describeConcurrentHabitWrites(platform: HabitWritePlatform, more?: () => void): void {
  describe('concurrent habit writes', () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${DAY}T12:00:00Z`)) })
    afterEach(() => { platform.getClient().clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

    it.each<[HabitWrite, number, HabitWrite, number, string, string[]]>([
      ['log', 150, 'log', 600, '', ['abc', 'bc', 'c']],
      ['skip', 150, 'skip', 600, '', ['abc', 'bc', 'c']],
      ['log', 600, 'log', 150, '', ['abc', 'bc', 'c']],
      ['skip', 600, 'skip', 150, '', ['abc', 'bc', 'c']],
      ['bulkSkip', 150, 'log', 600, '', ['abc', 'bc', 'c']],
      ['log', 150, 'bulkSkip', 600, '', ['abc', 'bc', 'c']],
      ['log', 150, 'remove', 600, '', ['abc', 'bc', 'c']],
      ['remove', 150, 'log', 600, '', ['abc', 'bc', 'c']],
      ['log', 150, 'log', 600, 'b', ['abc', 'bc', 'c', 'bc']],
    ])('%s a in %i ms, then %s b in %i ms, failing: "%s"', async (first, a, second, b, failing, expected) => {
      const { server, seen, hooks, readList, advance, write } = await startHabitWrites(platform, 'abc', { a, b }, failing)
      await write(first, 'a')
      await advance(50)
      await write(second, 'b')
      await advance(900)
      expect(seen).toEqual(expected)
      expect(server.listReads).toBe(1)
      expect(readList()).toEqual(server.items())
      hooks.unmount()
    })

    it.each<[HabitWrite, HabitWrite]>([['log', 'log'], ['log', 'skip'], ['skip', 'log'], ['bulkLog', 'log'], ['log', 'remove'], ['remove', 'log']])('celebrates once, after the last of %s and %s', async (first, second) => {
      const { hooks, advance, write } = await startHabitWrites(platform, 'ab', { a: 150, b: 600 })
      await write(first, 'a')
      await advance(50)
      await write(second, 'b')
      await advance(200)
      expect(platform.getCelebration()).toBeNull()
      await advance(700)
      expect(platform.getCelebration()).toMatchObject({ kind: 'all-done' })
      hooks.unmount()
    })
    more?.()
  })
}
