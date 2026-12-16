import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockHabitScheduleChild, createMockHabitScheduleItem, createMockProfile } from '@orbit/shared/__tests__/factories'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { formatAPIDate } from '@orbit/shared/utils'
import { HabitList } from '@/components/habits/habit-list'

const server = vi.hoisted(() => ({ items: [] as HabitScheduleItem[], listReads: 0 }))
const rowRenders = vi.hoisted(() => [] as string[])
const stable = vi.hoisted(() => {
  const t = (key: string, values?: Record<string, unknown>) => values ? `${key}${JSON.stringify(values)}` : key
  return { t, router: { push: () => {}, refresh: () => {}, replace: () => {} }, search: new URLSearchParams() }
})

vi.mock('next-intl', () => ({ useTranslations: () => stable.t, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => stable.router, useSearchParams: () => stable.search, usePathname: () => '/' }))
const profile = createMockProfile({ timeZone: undefined })
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile }) }))
vi.mock('@/app/(app)/today-provider', () => ({ useToday: () => formatAPIDate(new Date()) }))

vi.mock('@/lib/api-fetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api-fetch')>()),
  fetchJson: async (url: string) => {
    if (url.includes('count')) return { count: server.items.length }
    if (!url.startsWith('/api/habits?')) return {}
    server.listReads += 1
    return structuredClone({ items: server.items, totalCount: server.items.length, totalPages: 1, page: 1, pageSize: 200 })
  },
}))

vi.mock('@/lib/actions/habits', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/actions/habits')>()),
  logHabit: async (habitId: string) => {
    const done = { isCompleted: true, isLoggedInRange: true }
    server.items = server.items.map((item) => item.id === habitId ? { ...item, ...done }
      : { ...item, children: item.children.map((child) => child.id === habitId ? { ...child, ...done } : child) })
    return { ok: true, data: { logId: 'log-1', isFirstCompletionToday: false, currentStreak: 0 } }
  },
}))

vi.mock('@/components/habits/habit-row-content', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/habits/habit-row-content')>()
  return {
    ...actual,
    buildHabitRowMetaTokens: (...args: Parameters<typeof actual.buildHabitRowMetaTokens>) => {
      rowRenders.push(args[0].id)
      return actual.buildHabitRowMetaTokens(...args)
    },
  }
})

const today = formatAPIDate(new Date())
const schedule = { dueDate: today, scheduledDates: [today] }

beforeEach(() => {
  rowRenders.length = 0
  server.listReads = 0
  server.items = Array.from({ length: 18 }, (_, index) => createMockHabitScheduleItem({
    id: `habit-${index}`, title: `Habit ${index}`, position: index, ...schedule,
  }))
  server.items.push(createMockHabitScheduleItem({
    id: 'parent', title: 'Parent', position: 18, hasSubHabits: true, ...schedule,
    children: [createMockHabitScheduleChild({ id: 'child', title: 'Child', ...schedule })],
  }))
})

async function renderToday() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { container } = render(
    <QueryClientProvider client={client}>
      <HabitList filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(container.querySelectorAll('[data-testid="habit-row"]')).toHaveLength(20))
  await settle()
  return container
}

async function settle() {
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)))
}

describe('the habit rows that one log renders on Hoje with 20 habits', () => {
  it.each([
    { logged: 'habit-3', changed: ['habit-3'] },
    { logged: 'child', changed: ['child', 'parent'] },
  ])('renders only $changed for a log of $logged', async ({ logged, changed }) => {
    const container = await renderToday()
    const reads = server.listReads
    rowRenders.length = 0

    fireEvent.click(container.querySelector(`[data-habit-id="${logged}"] [data-habit-row-control="check"]`)!)
    await waitFor(() => expect(server.listReads).toBeGreaterThan(reads))
    await settle()

    expect(container.querySelector(`[data-habit-id="${logged}"] [data-habit-check]`)).toHaveAttribute('data-status', 'done')
    expect(new Set(rowRenders)).toEqual(new Set(changed))
    expect(rowRenders.length).toBeLessThanOrEqual(3)
  })
})
