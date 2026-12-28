import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { habitKeys } from '@orbit/shared/query'
import { formatAPIDate, formatAPIDateInTimeZone, habitListQueryFilters } from '@orbit/shared/utils'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { inPlaceDayFixture, nestedDaySummaryFixture } from '@orbit/shared/__tests__/in-place-block-fixtures'
import type { DaySummaryCard as DaySummaryCardData } from '@orbit/shared/types/chat'
import { DaySummaryCard } from '@/components/chat/day-summary-card'
import { logHabit } from '@/lib/actions/habits'
import { useAuthStore } from '@/stores/auth-store'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'

vi.mock('@/lib/actions/habits', () => ({ logHabit: vi.fn() }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn(), showPersistentError: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string, values?: Record<string, unknown>) => values ? `${key}:${JSON.stringify(values)}` : key }))

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  vi.mocked(logHabit).mockImplementation(() => new Promise(() => {}))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

function mountDay(habit: HabitScheduleItem, date = inPlaceDayFixture.date, summary?: DaySummaryCardData) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  const key = habitKeys.list(habitListQueryFilters({ dateFrom: date, dateTo: date, includeGeneral: true, includeOverdue: true }, true))
  client.setQueryData(key, [habit])
  const snapshot = summary ?? { ...inPlaceDayFixture, date, due: 1, rows: [{ ...inPlaceDayFixture.rows![0]!, isBadHabit: habit.isBadHabit }] }
  const view = render(<QueryClientProvider client={client}><DaySummaryCard daySummary={snapshot} /></QueryClientProvider>)
  return { client, key, view }
}

it.each(['bad', 'flexible'] as const)('does not send a second log as undo for a logged %s habit', async (kind) => {
  const { client, view } = mountDay(createMockHabitScheduleItem({ id: 'habit-1', title: 'Habit 1', isBadHabit: kind === 'bad', isFlexible: kind === 'flexible', isLoggedInRange: true }))
  const status = view.container.querySelector('[data-status]')!
  const control = status.closest('button')
  fireEvent.click(control ?? screen.getByRole('button', { name: 'chat.habitList.open:{"name":"Habit 1"}' }))
  await act(async () => { await Promise.resolve() })
  expect(logHabit).not.toHaveBeenCalled()
  expect(control).toBeNull()
  expect(screen.queryByRole('button', { name: /chat.habitList.unlog/ })).not.toBeInTheDocument()
  expect(status).toHaveAttribute('data-status', kind === 'bad' ? 'bad' : 'done')
  view.unmount(); client.clear()
})

it('writes the retained displayed day after account midnight while it is still device today and updates that cache optimistically', async () => {
  vi.stubEnv('TZ', 'UTC')
  vi.setSystemTime(new Date('2026-10-17T18:00:00Z'))
  expect(formatAPIDateInTimeZone(new Date(), 'Asia/Tokyo')).toBe('2026-10-18')
  const date = formatAPIDate(new Date())
  const { client, key, view } = mountDay(createMockHabitScheduleItem({ id: 'habit-1', title: 'Habit 1', dueDate: date }), date)
  expect(screen.getByRole('img', { name: 'chat.habitList.pending' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'chat.habitList.log:{"name":"Habit 1"}' }))
  await waitFor(() => expect(logHabit).toHaveBeenCalledWith('habit-1', { date }, 'account-a', expect.any(String), expect.any(AbortSignal)))
  await waitFor(() => expect(screen.getByRole('button', { name: 'chat.habitList.unlog:{"name":"Habit 1"}' })).toBeInTheDocument())
  expect(view.container.querySelector('.cv-wheel [data-done="true"]')).not.toBeNull()
  expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.isLoggedInRange).toBe(true)
  view.unmount(); client.clear()
})

it.each([false, true])('reconciles a nested log from logged=%s before the request settles and rolls it back on failure', async (logged) => {
  const snapshot: DaySummaryCardData = {
    ...nestedDaySummaryFixture, done: Number(logged), completionRate: Number(logged) * 50,
    rows: nestedDaySummaryFixture.rows!.map(row => row.depth > 0 ? { ...row, status: logged ? 'done' : 'today' } : row),
  }
  const habit = createMockHabitScheduleItem({
    id: 'habit-1', title: 'Habit 1', dueDate: snapshot.date, hasSubHabits: true,
    scheduledDates: [snapshot.date], instances: [{ date: snapshot.date, status: 'Pending', logId: null }],
    children: [createMockHabitScheduleChild({
      id: 'child-1', title: 'Stretch', dueDate: snapshot.date, isLoggedInRange: logged, scheduledDates: [snapshot.date],
      instances: [{ date: snapshot.date, status: logged ? 'Completed' : 'Pending', logId: logged ? '11111111-1111-4111-8111-111111111111' : null }],
    })],
  })
  let rejectRequest!: (error: Error) => void
  vi.mocked(logHabit).mockImplementationOnce(() => new Promise((_, reject) => { rejectRequest = reject }))
  const { client, key, view } = mountDay(habit, snapshot.date, snapshot)
  const initialAction = `chat.habitList.${logged ? 'unlog' : 'log'}:{"name":"Stretch"}`
  const optimisticAction = `chat.habitList.${logged ? 'log' : 'unlog'}:{"name":"Stretch"}`
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', logged ? '50' : '0')
  fireEvent.click(screen.getByRole('button', { name: initialAction }))
  await waitFor(() => expect(logHabit).toHaveBeenCalledWith('child-1', { date: snapshot.date }, 'account-a', expect.any(String), expect.any(AbortSignal)))
  await waitFor(() => expect(screen.getByRole('button', { name: optimisticAction })).toBeInTheDocument())
  expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.children[0]?.isLoggedInRange).toBe(!logged)
  expect(screen.getByText(`chat.daySummary.doneOfDue:{"done":${Number(!logged)},"due":2}`)).toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', logged ? '0' : '50')
  expect(screen.getByRole('button', { name: 'chat.habitList.log:{"name":"Habit 1"}' })).toBeEnabled()
  await act(async () => { rejectRequest(new Error('offline')); await Promise.resolve() })
  await waitFor(() => expect(screen.getByRole('button', { name: initialAction })).toBeEnabled())
  expect(client.getQueryData<HabitScheduleItem[]>(key)?.[0]?.children[0]?.isLoggedInRange).toBe(logged)
  expect(screen.getByText(`chat.daySummary.doneOfDue:{"done":${Number(logged)},"due":2}`)).toBeInTheDocument()
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', logged ? '50' : '0')
  view.unmount(); client.clear()
})
