import { focusManager, onlineManager, QueryObserver, type QueryClient } from '@tanstack/query-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '../api'
import { habitKeys, habitListQueryOptions, profileKeys } from '../query'
import type { HabitScheduleItem, PaginatedResponse } from '../types/habit'
import { buildChildrenIndex, createHabitVisibilityHelpers, habitViewQueryOptions, normalizeHabits } from '../utils'
import { createMockHabitScheduleItem, createMockProfile } from './factories'

const DAY = '2026-09-12'
export const DAY_FILTERS = { dateFrom: DAY, dateTo: DAY, includeOverdue: true }
const LIST_KEY = habitKeys.list({ ...DAY_FILTERS, completeDay: true })

type LoggedWrite = 'log' | 'skip' | 'bulkLog' | 'bulkSkip' | 'remove'
export const OTHER_WRITES = ['restore', 'update', 'create', 'createSub', 'bulkCreate', 'duplicate', 'move', 'bulkMove', 'reorder', 'checklist', 'bulkDelete'] as const
type OtherWrite = (typeof OTHER_WRITES)[number]
type HabitWrite = LoggedWrite | OtherWrite

type Mutation = { mutateAsync: (input: never) => Promise<unknown> }
const uuidOf = (id: string) => `00000000-0000-4000-8000-00000000000${id}`

const isListRead = (pathname: string, init?: RequestInit) => pathname === API.habits.list && (init?.method ?? 'GET') === 'GET'
// WHY: a bulk body also holds random ids, such as the skipId, so a key matches only as a whole JSON string: its own id or its test uuid. https://datatracker.ietf.org/doc/html/rfc9562#section-5.4
const writtenHabit = (pathId: string | undefined, body: string, delays: Record<string, number>) =>
  pathId && pathId in delays ? pathId : Object.keys(delays).find((key) => body.includes(`"${key}"`) || body.includes(`"${uuidOf(key)}"`))

/** Binds the real mutation hooks of the other habit list writes to one caller for each write. */
export function bindOtherWrites(m: Record<OtherWrite, Mutation>): Record<OtherWrite, (id: string) => Promise<unknown>> {
  const run = (write: OtherWrite, input: unknown) => m[write].mutateAsync(input as never)
  return {
    restore: (id) => run('restore', id),
    update: (id) => run('update', { habitId: id, data: { title: 'Renamed', isBadHabit: false } }),
    create: (id) => run('create', { title: id }),
    createSub: (id) => run('createSub', { parentId: id, data: { title: 'Child' } }),
    bulkCreate: (id) => run('bulkCreate', { habits: [{ title: id }] }),
    duplicate: (id) => run('duplicate', id),
    move: (id) => run('move', { habitId: id, data: { parentId: null } }),
    bulkMove: (id) => run('bulkMove', { habitIds: [uuidOf(id)], parentId: null }),
    reorder: (id) => run('reorder', { positions: [{ habitId: id, position: 0 }] }),
    checklist: (id) => run('checklist', { habitId: id, items: [] }),
    bulkDelete: (id) => run('bulkDelete', [id]),
  }
}

export interface HabitWritePlatform {
  getClient: () => QueryClient
  /** Mounts the real hooks with `DAY_FILTERS` and returns one caller for each write. `view` holds the list options of a real screen. */
  mount: (view?: ReturnType<typeof habitViewQueryOptions>) => Promise<Record<HabitWrite, (id: string) => Promise<unknown>> & { refetch: () => Promise<unknown>; unmount: () => void }>
  act: (action: () => Promise<void>) => Promise<void>
  getCelebration: () => unknown
}

function applyWrite({ completed, gone }: Record<'completed' | 'gone', Set<string>>, id: string, pathname: string, method: string | undefined): void {
  if (pathname.endsWith('/log') && completed.has(id)) completed.delete(id)
  else if (pathname.endsWith('/log') || pathname === API.habits.bulkLog) completed.add(id)
  else if (pathname.endsWith('/restore')) gone.delete(id)
  else if (pathname.endsWith('/skip') || pathname === API.habits.bulkSkip || method === 'DELETE') gone.add(id)
}

/** A server that applies a write after its delay, and lists the writes it has applied. A single log is a toggle, as in orbit-api. */
export function stubHabitServer(client: QueryClient, ids: string, delays: Record<string, number>, failing = '') {
  const completed = new Set<string>()
  const gone = new Set<string>()
  const server = { listReads: 0, logWrites: 0, failing, items: () =>[...ids].filter((id) => !gone.has(id)).map((id) => createMockHabitScheduleItem({
    id, dueDate: DAY, scheduledDates: [DAY], isCompleted: completed.has(id), isLoggedInRange: completed.has(id),
    instances: [{ date: DAY, status: completed.has(id) ? 'Completed' : 'Pending', logId: completed.has(id) ? `log-${id}` : null }],
  })) }
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, 'https://orbit.test')
    if (isListRead(pathname, init)) {
      server.listReads += 1
      await wait(80)
      const items = server.items()
      return Response.json({ items, page: 1, pageSize: 50, totalCount: items.length, totalPages: 1 })
    }
    const isBulk = pathname === API.habits.bulkSkip || pathname === API.habits.bulkLog
    const body = typeof init?.body === 'string' ? init.body : ''
    const pathId = pathname.split('/')[3]
    const id = writtenHabit(pathId, body, delays)
    if (!id) return Response.json({})
    if (pathname.endsWith('/log')) server.logWrites += 1
    await wait(delays[id]!)
    if (id === server.failing) return Response.json({ error: 'failed' }, { status: 400 })
    const isLog = pathname.endsWith('/log') || pathname === API.habits.bulkLog
    applyWrite({ completed, gone }, id, pathname, init?.method)
    if (pathname === API.habits.bulk && init?.method === 'DELETE') return Response.json({ results: [{ index: 0, status: 'Success', habitId: id, error: null }] })
    if (isBulk) return Response.json({ results: [{ index: 0, status: 'Success', habitId: id, logId: isLog ? `log-${id}` : null, error: null }] })
    if (isLog) return Response.json({ logId: `log-${id}`, isFirstCompletionToday: false, currentStreak: 1 })
    if (pathname.endsWith('/skip') || pathname.endsWith('/restore') || init?.method === 'DELETE') return new Response(null, { status: 204 })
    return Response.json({ id, results: [{ index: 0, status: 'Success', habitId: uuidOf(id), title: id, error: null, field: null }] })
  })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC' }))
  client.setQueryData(LIST_KEY, server.items())
  client.setQueryData(habitKeys.listTotalCount(DAY_FILTERS), ids.length)
  return { server, readList: () => client.getQueryData<HabitScheduleItem[]>(LIST_KEY) }
}

export async function startHabitWrites(platform: HabitWritePlatform, ids: string, delays: Record<string, number>, failing = '', view?: ReturnType<typeof habitViewQueryOptions>) {
  const rejected: unknown[] = []
  const client = platform.getClient()
  const { server } = stubHabitServer(client, ids, delays, failing)
  const readVisible = () => {
    const habitsById = normalizeHabits(client.getQueryData<HabitScheduleItem[]>(LIST_KEY) ?? [])
    const { hasVisibleContent } = createHabitVisibilityHelpers({ habitsById, childrenByParent: buildChildrenIndex(habitsById),
      selectedDate: DAY, searchQuery: '', showCompleted: false, recentlyCompletedIds: new Set() })
    return [...habitsById.values()].filter(hasVisibleContent).map(({ id }) => id).join('')
  }
  const seen = [readVisible()]
  client.getQueryCache().subscribe(() => { if (readVisible() !== seen.at(-1)) seen.push(readVisible()) })
  const hooks = await platform.mount(view)
  return {
    server, seen, rejected, hooks, readList: () => client.getQueryData(LIST_KEY),
    advance: (ms: number) => platform.act(async () => { await vi.advanceTimersByTimeAsync(ms) }),
    write: (kind: HabitWrite, id: string) => platform.act(async () => { void hooks[kind](id).then(hooks.refetch).catch((error) => { if (!failing) rejected.push(error) }) }),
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

    it.each(OTHER_WRITES.flatMap((other) => [[other, 'log'], ['log', other]] as const))('reads the list once for %s a in 150 ms and %s b in 600 ms', async (first, second) => {
      const { server, rejected, hooks, readList, advance, write } = await startHabitWrites(platform, 'abc', { a: 150, b: 600 })
      await write(first, 'a')
      await advance(50)
      await write(second, 'b')
      await advance(900)
      expect(rejected).toEqual([])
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

    const wakes: [string, (client: QueryClient) => Promise<unknown>][] = [
      ['an account event invalidation', (client) => client.invalidateQueries({ queryKey: habitKeys.all })],
      ['a refetch of the lists', (client) => client.refetchQueries({ queryKey: habitKeys.lists() })],
      ['a window focus on stale lists', async (client) => { await client.invalidateQueries({ queryKey: habitKeys.all, refetchType: 'none' }); focusManager.setFocused(false); focusManager.setFocused(true) }],
      ['a reconnect on stale lists', async (client) => { await client.invalidateQueries({ queryKey: habitKeys.all, refetchType: 'none' }); onlineManager.setOnline(false); onlineManager.setOnline(true) }],
    ]
    it.each(wakes)('keeps a habit out of the list when %s runs between log a and log b', async (_name, wake) => {
      const { server, seen, hooks, readList, advance, write } = await startHabitWrites(platform, 'abc', { a: 150, b: 600 })
      await write('log', 'a')
      await advance(50)
      await write('log', 'b')
      await advance(50)
      await platform.act(async () => { void wake(platform.getClient()) })
      await advance(1000)
      expect(seen).toEqual(['abc', 'bc', 'c'])
      expect(server.listReads).toBe(1)
      expect(readList()).toEqual(server.items())
      hooks.unmount()
    })
    it('sends no list request for one log of a plain habit, and keeps the row with the server log id', async () => {
      const { server, hooks, advance } = await startHabitWrites(platform, 'ab', { a: 150 }, '', habitViewQueryOptions('today', DAY))
      const client = platform.getClient()
      client.setQueryData<HabitScheduleItem[]>(LIST_KEY, (items) => items?.map((item) => ({ ...item, checklistItems: [{ text: 'Stretch', isChecked: true }] })))
      await advance(100)
      expect(server.listReads).toBe(2)
      await platform.act(async () => { void hooks.log('a') })
      await advance(900)
      expect(server.listReads).toBe(2)
      expect(client.getQueryData<HabitScheduleItem[]>(LIST_KEY)?.[0]).toMatchObject({
        isLoggedInRange: true, checklistItems: [{ text: 'Stretch', isChecked: false }], instances: [{ date: DAY, status: 'Completed', logId: 'log-a' }],
      })
      expect(client.getQueryState(LIST_KEY)?.isInvalidated).toBe(true)
      hooks.unmount()
    })
    it('reads a list again when its first read ends during a log of a plain habit', async () => {
      const { server, hooks, advance } = await startHabitWrites(platform, 'ab', { a: 300 })
      const client = platform.getClient()
      await platform.act(async () => { void hooks.log('a') })
      await advance(10)
      const allView = new QueryObserver(client, habitListQueryOptions({}, {}, client, { getAccountGeneration: () => 0, readPage: async () => (await fetch(API.habits.list)).json() as Promise<PaginatedResponse<HabitScheduleItem>> }))
      const unsubscribe = allView.subscribe(() => {})
      await advance(900)
      expect(allView.getCurrentResult().data).toEqual(server.items())
      unsubscribe()
      hooks.unmount()
    })
    more?.()
  })
}
