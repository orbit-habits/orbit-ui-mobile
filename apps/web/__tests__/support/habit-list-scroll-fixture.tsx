import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import en from '@orbit/shared/i18n/en.json'
import { getAccountDay } from '@orbit/shared/utils'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import { bulkSkipResultSchema, type BulkSkipItemRequest } from '@orbit/shared/types/habit'
import { SelectionTray } from '@/components/habits/selection-tray'
import { ShellWide } from '@/components/shell/shell-wide'
import { RouteTransitionShell } from '@/components/motion/route-transition-shell'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { TodayProvider } from '@/app/(app)/today-provider'
import { useTodayPage } from '@/app/(app)/use-today-page'
import { TodayHabitsPanel } from '@/app/(app)/today-page-view'
import { TodayHeaderRegion } from '@/__tests__/support/today-day-row'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'

const date = getAccountDay(new Date(), 'UTC')
let items = Array.from({ length: Number(document.getElementById('root')!.dataset.count ?? 30) }, (_, index) => makeHabitScheduleItem({
  id: `skip-${index}`, title: `Habit ${index}`, position: index, dueDate: date, scheduledDates: [date],
  children: [], hasSubHabits: false,
}))
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const profile = { ...profileFixture, language: 'en', timeZone: 'UTC' }
client.setQueryData(profileKeys.detail(), profile)
client.setQueryData(habitKeys.count(), items.length)

globalThis.fetch = async (input, init) => {
  const path = input instanceof Request ? input.url : input.toString()
  // WHY: the browser sends the skip to the BFF route, https://github.com/orbit-habits/orbit-tickets/issues/3167
  if (init?.method && init.method !== 'GET') {
    const result = await window.skipScrollFixture(path, { body: typeof init.body === 'string' ? init.body : '' })
    return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } })
  }
  const body = path.startsWith(API.habits.list) ? { items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 200 }
    : path === API.profile.get ? profile : null
  if (body === null) throw new Error(`Unexpected fixture read: ${path}`)
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
}

declare global {
  interface Window {
    skipScrollFixture: (path: string, options: { body: string }) => Promise<unknown>
  }
}
window.skipScrollFixture = async (path, options) => {
  if (path !== API.habits.bulkSkip) throw new Error(`Unexpected fixture write: ${path}`)
  const input = JSON.parse(options.body) as { items: BulkSkipItemRequest[] }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  const skipped = new Set(input.items.map(item => item.habitId))
  items = items.filter(item => !skipped.has(item.id))
  return bulkSkipResultSchema.parse({ results: input.items.map(({ habitId }, index) => ({ index, status: 'Success', habitId, error: null })) })
}

function Fixture() {
  const view = useTodayPage(date, null)
  const showAll = view.changeView
  useEffect(() => { showAll('all') }, [showAll])
  const selecting = view.isSelectMode
  return <ShellWide items={[]} activeId="hoje" navLabel="Navigation" conversationEntryRow={{ label: 'Orbit', onOpen: () => {} }}
    tabBar={<BottomTabBar activeId="hoje" label="Navigation" onSelect={() => {}} createLabel="Create" onCreate={() => {}} items={[{ id: 'hoje', href: '/', label: 'Today', icon: () => null }]} />}
    composer={selecting ? <SelectionTray selectedCount={view.selectedHabitIds.size} skippableCount={view.selection.skippableCount} onBulkLog={() => {}}
      onBulkMove={() => {}} onBulkDelete={() => {}}
      onBulkSkip={() => { void view.selection.confirmBulkSkip() }} /> : undefined}>
    <div id="orbit-main" className="flex min-h-full flex-col"><RouteTransitionShell className="flex flex-1 flex-col">
      <div className="relative mx-auto w-full max-w-[740px]"><div className="flex min-w-0 flex-col gap-6">
        <TodayHeaderRegion view={view} />
        <TodayHabitsPanel view={view} onDialScene={() => {}} />
      </div></div>
    </RouteTransitionShell></div>
  </ShellWide>
}

createRoot(document.getElementById('root')!).render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
  <QueryClientProvider client={client}><TodayProvider><Fixture /></TodayProvider></QueryClientProvider>
</NextIntlClientProvider>)
