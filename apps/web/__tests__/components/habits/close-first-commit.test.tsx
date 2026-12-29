import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockProfile, createMockRescheduleSuggestion } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import AppLayout from '@/app/(app)/layout'
import HabitCreatePage from '@/app/(app)/habits/new/page'
import HabitDetailPage from '@/app/(app)/habits/[id]/page'
import { clearAppNavigationHistory, updateAppNavigationHistory } from '@/lib/app-navigation-history'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

interface Fiber { elementType: { name?: string } | null; type: { name?: string } | null; child: Fiber | null; sibling: Fiber | null; memoizedProps: unknown }
const renders = vi.hoisted(() => {
  const counts: Record<string, number> = {}
  const seen = new WeakSet<object>()
  const watched = ['ShellWide', 'BottomTabBar', 'HabitDetailContent', 'CreateHabitModal']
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
const today = '2026-09-12'
const next = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }, search: new URLSearchParams(), t: (key: string) => key }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => ({ value: makeAccessToken('account-a') }) }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => next.router, useParams: () => ({ id: 'habit-1' }), useSearchParams: () => next.search, usePathname: () => '/habits/habit-1' }))
vi.mock('next-intl', () => ({ useTranslations: () => next.t, useLocale: () => 'en' }))


beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${today}T09:00:00.000Z`))
  for (const spy of Object.values(next.router)) spy.mockClear()
  const detail = makeHabitDetail()
  const items = Array.from({ length: 30 }, (_, position) => makeHabitScheduleItem({ id: position === 0 ? detail.id : `habit-${position + 10}`, title: `habit-${position}`, position, dueDate: today, scheduledDates: [today] }))
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input, 'http://localhost').pathname
    const reads: Record<string, unknown> = {
      [API.habits.list]: { items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 },
      [API.habits.count]: { count: items.length },
      [API.habits.get(detail.id)]: detail,
      [`${API.habits.get(detail.id)}/logs`]: [],
      [API.habits.metrics(detail.id)]: { currentStreak: 2, longestStreak: 4, weeklyCompletionRate: 80, monthlyCompletionRate: 75, totalCompletions: 2, lastCompletedDate: '2026-08-27' },
      [API.habits.rescheduleSuggestion(detail.id)]: { suggestion: createMockRescheduleSuggestion(), fromCache: false },
      [API.profile.get]: createMockProfile({ timeZone: 'UTC', hasImportedCalendar: true, hasSeenImportPrompt: true }),
      [API.config.get]: createMockConfigResponse(),
      [API.tags.list]: [],
    }
    return path in reads ? Response.json(reads[path]) : new Response(null, { status: 404 })
  })
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Ada', email: 'ada@example.com' })
  useUIStore.setState(useUIStore.getInitialState())
  next.search = new URLSearchParams({ date: today })
  globalThis.history.replaceState(null, '', `/habits/habit-1?date=${today}`)
  updateAppNavigationHistory(`/?date=${today}`, 'init')
  updateAppNavigationHistory(`/habits/habit-1?date=${today}`, 'push')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); useAuthStore.setState(useAuthStore.getInitialState()); clearAppNavigationHistory(); globalThis.history.replaceState(null, '', '/') })

const shellRenders = () => { const { HabitDetailContent: _detail, CreateHabitModal: _create, ...shell } = renders.counts; return shell }

async function mountPushed(page: React.ReactNode, ready: () => void, pushed: 'HabitDetailContent' | 'CreateHabitModal') {
  renders.reset()
  render(<AppLayout>{page}</AppLayout>)
  await waitForLazyContent()
  await waitFor(ready)
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
  expect(renders.counts).toMatchObject({ ShellWide: expect.any(Number), [pushed]: expect.any(Number) })
  expect(renders.counts.BottomTabBar).toBeUndefined()
  const opening = { ...renders.counts }
  renders.reset()
  return opening
}

describe('the first commit of the close control on a pushed screen', () => {
  it('renders the detail screen at most once and renders no shell or tab bar when the habit detail closes', async () => {
    await mountPushed(<HabitDetailPage />, () => expect(screen.getByRole('button', { name: 'common.backToToday' })).toBeDefined(), 'HabitDetailContent')

    act(() => { fireEvent.click(screen.getByRole('button', { name: 'common.backToToday' })) })

    expect(next.router.back).toHaveBeenCalledOnce()
    expect(shellRenders()).toEqual({})
    expect(renders.counts.HabitDetailContent ?? 0).toBeLessThanOrEqual(1)
  })

  it('builds no form of a new habit while the habit page opens', async () => {
    const opening = await mountPushed(<HabitDetailPage />, () => expect(screen.getByRole('button', { name: 'common.backToToday' })).toBeDefined(), 'HabitDetailContent')

    expect(opening).not.toHaveProperty('CreateHabitModal')
  })

  it('renders the create screen at most once and renders no shell or tab bar when the create screen closes', async () => {
    await mountPushed(<HabitCreatePage />, () => expect(screen.getByRole('button', { name: 'habits.flow.close' })).toBeDefined(), 'CreateHabitModal')

    act(() => { fireEvent.click(screen.getByRole('button', { name: 'habits.flow.close' })) })

    expect(shellRenders()).toEqual({})
    expect(renders.counts.CreateHabitModal ?? 0).toBeLessThanOrEqual(1)
    await waitFor(() => expect(next.router.replace).toHaveBeenCalledOnce())
    expect(shellRenders()).toEqual({})
  })
})
