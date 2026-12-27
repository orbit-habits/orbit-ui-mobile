import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import { getAccountDay } from '@orbit/shared/utils'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { TodayProvider } from '@/app/(app)/today-provider'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { useUIStore } from '@/stores/ui-store'

interface Fiber { elementType: { name?: string; type?: { name?: string } } | null; memoizedProps: unknown; child: Fiber | null; sibling: Fiber | null }

const WATCHED = ['TodayPageContent', 'TodayHabitsPanel', 'HabitList', 'TodayDial', 'Moon']
// WHY: react-dom reads this hook when it loads and hands it each committed tree. A component that rendered has a child with new props. https://github.com/aidenybai/bippy
const renders = vi.hoisted(() => {
  const state = { counts: {} as Record<string, number>, read: (() => {}) as (fiber: unknown) => void }
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberUnmount: () => {}, onCommitFiberRoot: (_id: number, root: { current: unknown }) => state.read(root.current) })
  return state
})
const seen = new WeakSet<object>()
renders.read = function read(next) {
  const stack = [next as Fiber]
  while (stack.length > 0) {
    const fiber = stack.pop()!
    const name = fiber.elementType?.name ?? fiber.elementType?.type?.name ?? ''
    const output = WATCHED.includes(name) ? fiber.child?.memoizedProps as object | undefined : undefined
    if (output && !seen.has(output)) { seen.add(output); renders.counts[name] = (renders.counts[name] ?? 0) + 1 }
    if (fiber.child) stack.push(fiber.child)
    if (fiber.sibling) stack.push(fiber.sibling)
  }
}

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('account-a') } : undefined), set: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)

const date = getAccountDay(new Date(), 'UTC')
const pause = (ms: number) => act(() => new Promise<void>((resolve) => { setTimeout(resolve, ms) }))
const wheel = () => document.querySelector<HTMLElement>('.k-dial')!
const inFront = () => document.querySelector('.k-moon[data-front]')?.getAttribute('data-habit-id')

async function openDay(size: number) {
  const items = Array.from({ length: size }, (_, index) => makeHabitScheduleItem({ id: `h-${index}`, title: `Habit ${index}`, position: index, dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false,
    isCompleted: false, isLoggedInRange: false, instances: [{ date, status: 'Pending', logId: null }] }))
  const profile = { ...profileFixture, language: 'en' as const, timeZone: 'UTC', lastCompletionDate: date }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  client.setQueryData(habitKeys.count(), size)
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    vi.setSystemTime(Date.now() + 1)
    const path = input instanceof Request ? input.url : input.toString()
    if (init?.method === 'POST') return Response.json({ logId: 'log-1', isFirstCompletionToday: false, currentStreak: 1 })
    if (path.startsWith(API.habits.list)) return Response.json({ items, totalCount: size, totalPages: 1, page: 1, pageSize: 2000 })
    return Response.json(path === API.profile.get ? profile : [])
  })
  render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><QueryClientProvider client={client}>
    <TodayProvider><TodayPageClient initialToday={date} initialHabits={null} initialProfile={profile} /></TodayProvider>
  </QueryClientProvider></NextIntlClientProvider>)
  await waitFor(() => expect(inFront()).toBe('h-0'), { timeout: 10_000 })
  // WHY: with no 3D the flat Orbit takes its place on its own timer, so the page is at rest only after it. https://github.com/orbit-habits/orbit-ui-mobile/blob/main/packages/scene/src/stand-in.js
  await waitFor(() => expect(document.querySelector('.k-scene-flat')).not.toBeNull(), { timeout: 10_000 })
  await pause(600)
  renders.counts = {}
  return client
}

beforeEach(() => vi.setSystemTime(PINNED_TEST_TIME))
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); useUIStore.setState(useUIStore.getInitialState()) })

const sizes = [10, 1000]

describe('what one act on the wheel renders', () => {
  it('a turn of one place renders the wheel once, never the page or the list, with 10 and with 1,000 habits', async () => {
    const seenCounts: Record<string, number>[] = []
    for (const size of sizes) {
      await openDay(size)
      fireEvent.keyDown(wheel(), { key: 'ArrowDown' })
      await pause(50)
      expect(inFront()).toBe('h-1')
      expect(renders.counts.TodayPageContent).toBeUndefined()
      expect(renders.counts.HabitList).toBeUndefined()
      expect(renders.counts.TodayDial).toBe(1)
      seenCounts.push({ ...renders.counts })
      cleanup()
    }
    expect(seenCounts[1]!.Moon).toBeLessThanOrEqual(19)
  }, 60_000)

  it('a pointer over a habit renders nothing', async () => {
    for (const size of sizes) {
      await openDay(size)
      const moon = document.querySelector('.k-moon[data-front]')!
      for (const event of ['pointerOver', 'pointerEnter', 'mouseOver', 'mouseEnter', 'pointerMove'] as const) fireEvent[event](moon)
      await pause(50)
      expect(renders.counts).toEqual({})
      cleanup()
    }
  }, 60_000)

  it('a check renders the same number of parts with 10 and with 1,000 habits', async () => {
    const seenCounts: Record<string, number>[] = []
    for (const size of sizes) {
      const client = await openDay(size)
      fireEvent.click(document.querySelector('.k-moon[data-front] .k-check')!)
      await pause(900)
      await waitFor(() => expect(client.isMutating() + client.isFetching()).toBe(0))
      expect(inFront()).toBe('h-1')
      seenCounts.push({ ...renders.counts })
      cleanup()
    }
    expect(seenCounts[1]!.TodayPageContent).toBe(seenCounts[0]!.TodayPageContent)
    expect(seenCounts[1]!.HabitList).toBe(seenCounts[0]!.HabitList)
    expect(seenCounts[1]!.TodayDial).toBe(seenCounts[0]!.TodayDial)
    expect(seenCounts[1]!.Moon).toBeLessThanOrEqual(seenCounts[1]!.TodayDial! * 19)
  }, 60_000)
})
