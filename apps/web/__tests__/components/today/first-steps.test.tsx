import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { Profile } from '@orbit/shared/types/profile'
import { getAccountDay } from '@orbit/shared/utils'
import { TodayPageClient } from '@/app/(app)/today-page-client'
import { TodayProvider } from '@/app/(app)/today-provider'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { useUIStore } from '@/stores/ui-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken('account-a') } : undefined), set: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))

const PINNED_TEST_TIME = new Date('2026-09-12T09:00:00.000Z')
vi.setSystemTime(PINNED_TEST_TIME)

const date = getAccountDay(new Date(), 'UTC')
const words = { en, 'pt-BR': ptBr }
type Locale = keyof typeof words
const stepsOf = (view: ReturnType<typeof render>) => view.container.querySelector<HTMLElement>('[data-first-steps]')
const wait = <T,>(check: () => T) => waitFor(check, { timeout: 5_000 })

function today({ locale = 'en', habits = 0, profile = {}, view = 'today' }: { locale?: Locale; habits?: number; profile?: Partial<Profile>; view?: 'today' | 'all' | 'general' }) {
  useUIStore.setState({ activeView: view })
  const items = Array.from({ length: habits }, (_, place) => makeHabitScheduleItem({ id: `h-${place}`, title: `Walk ${place}`, dueDate: date, scheduledDates: [date], children: [], hasSubHabits: false, isCompleted: false, isLoggedInRange: false }))
  const account = { ...profileFixture, language: locale, timeZone: 'UTC', isTrialActive: false, hasCompletedOnboarding: true, hasCompletedOnboardingChecklist: false, hasCreatedFirstHabit: false, hasLoggedFirstHabit: false, hasTriedAstra: false, lastCompletionDate: null, ...profile } as Profile
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), account)
  client.setQueryData(habitKeys.count(), habits)
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = input instanceof Request ? input.url : input.toString()
    const shown = path.includes('isGeneral=true') ? [] : items
    const body = path.startsWith(API.habits.list) ? { items: shown, totalCount: shown.length, totalPages: 1, page: 1, pageSize: 200 } : path === API.profile.get ? account : path === API.habits.count ? { count: habits } : []
    return Response.json(body)
  })
  return render(<NextIntlClientProvider locale={locale} messages={words[locale]} timeZone="UTC">
    <QueryClientProvider client={client}><TodayProvider><TodayPageClient initialToday={date} initialHabits={null} initialProfile={account} /></TodayProvider></QueryClientProvider>
  </NextIntlClientProvider>)
}

beforeEach(async () => {
  vi.setSystemTime(PINNED_TEST_TIME)
  useUIStore.persist.setOptions({ name: 'orbit-ui-store' })
  localStorage.setItem('orbit-ui-store', JSON.stringify({ state: { setupChecklistDismissed: false }, version: 6 }))
  await useUIStore.persist.rehydrate()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); useUIStore.setState(useUIStore.getInitialState()) })

describe('the first steps outside the wheel', () => {
  it.each([
    ['en', {}, '0 of 3 done'],
    ['en', { hasCreatedFirstHabit: true }, '1 of 3 done'],
    ['en', { hasCreatedFirstHabit: true, hasLoggedFirstHabit: true, hasTriedAstra: true }, "You're all set."],
    ['pt-BR', {}, '0 de 3 concluídos'],
    ['pt-BR', { hasTriedAstra: true }, '1 de 3 concluído'],
    ['pt-BR', { hasCreatedFirstHabit: true, hasLoggedFirstHabit: true, hasTriedAstra: true }, 'Tudo pronto.'],
  ] as const)('shows an account with no habit in %s its three steps and how many are done: %j', async (locale, profile, status) => {
    const view = today({ locale, profile })
    await wait(() => expect(stepsOf(view)).not.toBeNull())
    const steps = within(stepsOf(view)!)
    expect(steps.getByRole('heading', { name: words[locale].today.setupChecklist.title })).toBeVisible()
    expect(steps.getByRole('status')).toHaveTextContent(status)
    for (const name of Object.values(words[locale].today.setupChecklist.items)) expect(steps.getByText(name)).toBeVisible()
  })

  it.each(['all', 'general'] as const)('shows them in the view %s', async (view) => {
    const page = today({ habits: 2, view })
    await wait(() => expect(stepsOf(page)).not.toBeNull())
    expect(page.container.querySelectorAll('[data-first-steps]')).toHaveLength(1)
  })

  it('leaves them to the moons when the wheel stands on the day', async () => {
    const view = today({ habits: 2 })
    await wait(() => expect(view.container.querySelectorAll('.k-moon.k-step').length).toBeGreaterThan(0))
    expect(stepsOf(view)).toBeNull()
  })

  it.each([['a trial', { isTrialActive: true }], ['an account that finished them', { hasCompletedOnboardingChecklist: true }]])('shows none to %s', async (_, profile) => {
    const view = today({ profile })
    expect(await screen.findByRole('button', { name: en.habits.createHabit })).toBeVisible()
    expect(stepsOf(view)).toBeNull()
  })

  it('leaves the list while the person selects habits', async () => {
    const view = today({ habits: 2, view: 'all' })
    await wait(() => expect(stepsOf(view)).not.toBeNull())
    act(() => { useUIStore.setState({ isSelectMode: true }) })
    expect(stepsOf(view)).toBeNull()
  })

  it('takes the person to each open step, and a done step has no button', async () => {
    const view = today({ habits: 2, view: 'all', profile: { hasCreatedFirstHabit: true } })
    await wait(() => expect(stepsOf(view)).not.toBeNull())
    const steps = within(stepsOf(view)!)
    expect(steps.queryByRole('button', { name: en.today.setupChecklist.items.createHabit })).toBeNull()
    fireEvent.click(steps.getByRole('button', { name: en.today.setupChecklist.items.tryAstra }))
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
    act(() => { useUIStore.getState().setAstraConversationOpen(false) })
    fireEvent.click(steps.getByRole('button', { name: en.today.setupChecklist.items.logHabit }))
    expect(useUIStore.getState().activeView).toBe('today')
  })

  it.each(['createHabit', 'logHabit'] as const)('opens the create page from the step %s when there is no habit yet', async (step) => {
    const view = today({})
    await wait(() => expect(stepsOf(view)).not.toBeNull())
    fireEvent.click(within(stepsOf(view)!).getByRole('button', { name: en.today.setupChecklist.items[step] }))
    expect(useUIStore.getState().showCreateModal).toBe(true)
  })

  it('goes away when the person dismisses it', async () => {
    const view = today({})
    await wait(() => expect(stepsOf(view)).not.toBeNull())
    fireEvent.click(within(stepsOf(view)!).getByRole('button', { name: en.today.setupChecklist.dismiss }))
    await wait(() => expect(stepsOf(view)).toBeNull())
  })
})
