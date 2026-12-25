import { afterEach, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { adjacentHabitDayFilters, habitKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { buildHabitViewFilters, getAccountDay, habitListQueryFilters, shiftCalendarDate } from '@orbit/shared/utils'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { TodayProvider } from '@/app/(app)/today-provider'
import { HabitList } from '@/components/habits/habit-list'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

const date = getAccountDay(new Date(), 'UTC')
const parent = makeHabitScheduleItem({ id: 'parent', title: 'Read', dueDate: date, scheduledDates: [date], isCompleted: true, isLoggedInRange: true,
  instances: [{ date, status: 'Completed', logId: 'log-1' }] })
parent.children = parent.children.map((child) => ({ ...child, dueDate: date, scheduledDates: [date], isCompleted: true, isLoggedInRange: true }))
const late = makeHabitScheduleItem({ id: 'late', title: 'Walk', isOverdue: true, children: [], hasSubHabits: false })

afterEach(() => { vi.unstubAllGlobals(); useUIStore.setState(useUIStore.getInitialState()) })

const profile = { ...profileFixture, language: 'en' as const, timeZone: 'UTC' }
const dayFilters = (day: string) => buildHabitViewFilters({ dateStr: day, isTodayDate: true, searchQuery: '', selectedFrequency: null, selectedTagIds: [], showGeneralOnToday: false })

function openSavedDay(content: ReactNode = <TodayPageClient initialToday={date} initialHabits={null} initialProfile={profile} />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), profile)
  client.setQueryData(habitKeys.count(), 2)
  const dayBefore = shiftCalendarDate(date, -1)
  client.setQueryData<HabitScheduleItem[]>(habitKeys.list(habitListQueryFilters(adjacentHabitDayFilters(dayFilters(dayBefore), dayBefore)[1]!, true)), [parent])
  let answer!: (items: HabitScheduleItem[]) => void
  const items = new Promise<HabitScheduleItem[]>((resolve) => { answer = resolve })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = input instanceof Request ? input.url : input.toString()
    if (!path.startsWith(API.habits.list)) return Response.json(path === API.profile.get ? profile : [])
    const list = await items
    return Response.json({ items: list, totalCount: list.length, totalPages: 1, page: 1, pageSize: 200 })
  })
  const view = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    <QueryClientProvider client={client}><TodayProvider>{content}</TodayProvider></QueryClientProvider>
  </NextIntlClientProvider>)
  return { view, answer: (list: HabitScheduleItem[]) => act(async () => { answer(list); await items }) }
}

it('shows the saved day at once with no count and no finished day, then the list with the overdue habit', async () => {
  const { view, answer } = openSavedDay()
  await waitFor(() => expect(view.container.querySelector('[data-habit-id="parent"]')).not.toBeNull())
  expect(view.container.querySelector('[data-habit-id="late"]')).toBeNull()
  expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
  expect(screen.queryByText(/\d of \d/)).not.toBeInTheDocument()
  await answer([parent, late])
  await waitFor(() => expect(view.container.querySelector('[data-habit-id="late"]')).not.toBeNull())
  expect(screen.getByText('1 of 2')).toBeInTheDocument()
  expect(screen.getByText('1 of 1')).toBeInTheDocument()
  expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
})

it('finishes the day only when the list of Today says that nothing is open', async () => {
  const { view, answer } = openSavedDay()
  await waitFor(() => expect(view.container.querySelector('[data-habit-id="parent"]')).not.toBeNull())
  expect(view.container.querySelector('[data-screen="moment"]')).toBeNull()
  await answer([parent])
  await waitFor(() => expect(view.container.querySelector('[data-screen="moment"]')).not.toBeNull())
})

it('says that nothing is open only from the list of Today, never from the saved day', async () => {
  const { view, answer } = openSavedDay(<HabitList view="today" filters={dayFilters(date)} showCompleted={false} />)
  await waitFor(() => expect(view.container.querySelector('[data-habit-list]')).not.toBeNull())
  expect(screen.queryByText(en.habits.nothingOpen)).not.toBeInTheDocument()
  await answer([parent])
  expect(await screen.findByText(en.habits.nothingOpen)).toBeInTheDocument()
})
