import { Profiler } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import AppLayout from '@/app/(app)/layout'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

interface Fiber { elementType: { name?: string } | null; type: { name?: string } | null; child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown }
const renders = vi.hoisted(() => {
  const counts: Record<string, number> = {}
  const seen = new WeakSet<object>()
  const watched = ['ShellWide', 'BottomTabBar', 'TodayPageClient', 'HabitList', 'HabitRow', 'TodayDial', 'DayDial']
  function read(fiber: Fiber) {
    const name = fiber.elementType?.name ?? fiber.type?.name ?? ''
    const output = watched.includes(name) ? fiber.child?.memoizedProps as object : undefined
    if (output && !seen.has(output)) { seen.add(output); counts[name] = (counts[name] ?? 0) + 1 }
    if (fiber.child) read(fiber.child)
    if (fiber.sibling) read(fiber.sibling)
  }
  // WHY: react-dom reads this hook when it loads and hands it each committed tree. https://github.com/aidenybai/bippy
  Reflect.set(globalThis, '__REACT_DEVTOOLS_GLOBAL_HOOK__', { supportsFiber: true, inject: () => 1, onCommitFiberRoot: (_id: number, root: { current: Fiber }) => read(root.current), onCommitFiberUnmount: () => {} })
  return { counts, reset: () => { for (const name in counts) delete counts[name] } }
})
const next = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }, search: new URLSearchParams(), t: (key: string) => key }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => ({ value: makeAccessToken('account-a') }) }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => next.router, useParams: () => ({}), useSearchParams: () => next.search, usePathname: () => '/' }))
vi.mock('next-intl', () => ({ useTranslations: () => next.t, useLocale: () => 'en' }))

const today = '2026-09-12'
const commits: string[] = []
let shown: 'today' | 'all' = 'today'

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${today}T09:00:00.000Z`))
  for (const spy of Object.values(next.router)) spy.mockClear()
  const items = Array.from({ length: 30 }, (_, position) => createMockHabitScheduleItem({ id: `habit-${position}`, title: `habit-${position}`, position, dueDate: today, scheduledDates: [today] }))
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    if (path === API.habits.list) return Response.json({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })
    if (path === API.habits.count) return Response.json({ count: items.length })
    if (path === API.profile.get) return Response.json(createMockProfile({ timeZone: 'UTC', hasImportedCalendar: true, hasSeenImportPrompt: true }))
    if (path === API.config.get) return Response.json(createMockConfigResponse())
    return new Response(null, { status: 404 })
  })
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Ada', email: 'ada@example.com' })
  useUIStore.setState({ ...useUIStore.getInitialState(), activeView: shown })
  commits.length = 0
  render(<Profiler id="today" onRender={(_id, phase) => commits.push(phase)}><AppLayout><TodayPageClient initialToday={today} initialHabits={null} /></AppLayout></Profiler>)
  await waitForLazyContent()
  await waitFor(() => expect(document.querySelectorAll('[data-habit-id]:not([data-habit-id^="step:"])')).toHaveLength(shown === 'today' ? 10 : 30))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
  expect(renders.counts).toMatchObject({ ShellWide: expect.any(Number), BottomTabBar: expect.any(Number), HabitList: expect.any(Number) })
  commits.length = 0
  renders.reset()
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); useAuthStore.setState(useAuthStore.getInitialState()) })

describe('the first commit of a press, with 30 habits on Today', () => {
  it('commits at most once and renders no shell, tab bar or habit row when a tab opens another screen', () => {
    act(() => { fireEvent.click(screen.getAllByRole('link', { name: 'nav.calendar' })[0]!) })

    expect(next.router.push).toHaveBeenCalledExactlyOnceWith('/calendar')
    expect(commits.length).toBeLessThanOrEqual(1)
    expect(renders.counts).toEqual({})
  })

  it('commits at most once, renders the list and the dial once and no row when Hoje is pressed on Today', () => {
    act(() => { fireEvent.click(screen.getAllByRole('link', { name: 'nav.today' })[0]!) })

    expect(next.router.replace).not.toHaveBeenCalled()
    expect(commits.length).toBeLessThanOrEqual(1)
    expect(renders.counts).toEqual({ HabitList: 1, TodayDial: 1, DayDial: 1 })
  })

  it('brings a habit to the front in one commit, and the press on the habit in front opens its detail with no render', () => {
    const open = () => document.querySelector('[data-habit-id="habit-3"] [data-dial-open]')!
    act(() => { fireEvent.click(open()) })

    expect(next.router.push).not.toHaveBeenCalled()
    expect(document.querySelector('[data-habit-id="habit-3"]')!.hasAttribute('data-front')).toBe(true)
    expect(commits.length).toBeLessThanOrEqual(2)
    expect(renders.counts).toEqual({ HabitList: 1, TodayDial: 2, DayDial: 2 })
    commits.length = 0
    renders.reset()

    act(() => { fireEvent.click(open()) })

    expect(next.router.push).toHaveBeenCalledExactlyOnceWith(`/habits/habit-3?date=${today}&from=today`)
    expect(commits).toEqual([])
    expect(renders.counts).toEqual({})
  })
})

describe('the first commit of a press, with 30 habits on All', () => {
  beforeAll(() => { shown = 'all' })
  afterAll(() => { shown = 'today' })

  it('commits nothing and renders no row when the body of a habit row opens its detail', () => {
    expect(document.querySelectorAll('[data-testid="habit-row"]')).toHaveLength(30)
    act(() => { fireEvent.click(document.querySelector('[data-habit-id="habit-3"] [data-habit-row-control="body"], [data-habit-id="habit-3"] button')!) })

    expect(next.router.push).toHaveBeenCalledExactlyOnceWith(`/habits/habit-3?date=${today}&from=today`)
    expect(commits).toEqual([])
    expect(renders.counts).toEqual({})
  })

  it('commits at most once and renders no row when the check of a habit row is pressed', async () => {
    act(() => { fireEvent.click(document.querySelector('[data-habit-id="habit-3"] [data-habit-row-control="check"]')!) })

    expect(commits.length).toBeLessThanOrEqual(1)
    expect(renders.counts).toEqual({})
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
  })
})
