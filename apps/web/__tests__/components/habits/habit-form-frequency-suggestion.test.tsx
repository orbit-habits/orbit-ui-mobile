import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { API } from '@orbit/shared/api'
import { createMockConfig, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { stubUpstream } from '@/__tests__/support/server-api'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }))

const answer = { emoji: '📚', frequencyUnit: 'Week', frequencyQuantity: 3, days: [], isFlexible: true, flexibleTarget: 3, dueTime: '07:00', subHabits: [], checklistItems: [] }
const daily = { title: 'Read', frequencyUnit: 'Day' as const, frequencyQuantity: 1, dueTime: '08:00' }
let saved: Partial<NormalizedHabit> = daily

beforeEach(() => {
  saved = daily
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  stubUpstream(({ path }) => {
    if (path === API.habits.suggestSetup) return Response.json(answer)
    if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
    if (path === API.config.get) return Response.json(createMockConfig())
    return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), ...saved, id: path.slice(-7) } : [])
  })
})
afterEach(() => vi.unstubAllGlobals())

const control = () => screen.queryByRole('button', { name: 'habits.form.askAstra' })
const click = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const press = async (name: string | RegExp, role = 'button') => click(await screen.findByRole(role, { name }))
const titleField = () => screen.findByRole('textbox', { name: /habits.form.(?:taskDescribe|describe)$/ })
const typeTitle = async (title: string) => {
  const field = await titleField()
  await act(async () => { fireEvent.change(field, { target: { value: title } }) })
}
const chooseHabit = () => press(/^habits.form.typeHabit/, 'radio')

async function mount(modal: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient()}>{modal}</QueryClientProvider>)
  await titleField()
}

const openCreateForm = (parentHabit?: NormalizedHabit) => mount(<CreateHabitModal open onOpenChange={vi.fn()} parentHabit={parentHabit} />)

async function openEditForm(habit: Partial<NormalizedHabit> = daily) {
  saved = habit
  await mount(<EditHabitModal open onOpenChange={vi.fn()} habit={createMockHabit({ id: 'habit-a', ...habit })} />)
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'habits.form.suggestEmoji' })).toBeEnabled())
}

it('offers the frequency in the create form of a habit with a title and the default schedule', async () => {
  await openCreateForm()
  await chooseHabit()
  expect(control()).toBeNull()
  await typeTitle('Read')
  expect(control()).toBeEnabled()
})

it('offers the frequency in the edit form, proposes it on a press and keeps the saved time', async () => {
  await openEditForm()
  await press('habits.form.askAstra')
  await vi.waitFor(() => expect(screen.getByRole('spinbutton', { name: 'habits.form.timesCount' })).toHaveValue(3))
  expect(screen.getByRole('radio', { name: 'habits.form.timesPerUnit' })).toBeChecked()
  await vi.waitFor(() => expect(control()).toBeNull())
  await press(/^habits.form.timingAndReminder/)
  expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'habits.form.exactTime' })).value).toMatch(/0?8:00/)
})

it('hides the control once the person chooses the schedule by hand', async () => {
  await openEditForm()
  expect(control()).toBeEnabled()
  await press('habits.form.timesPerUnit', 'radio')
  expect(control()).toBeNull()
})

it('shows no control in the create form of a task', async () => {
  await openCreateForm()
  await typeTitle('Read')
  expect(control()).toBeNull()
})

it('shows no control in a sub-habit form', async () => {
  await openCreateForm(createMockHabit({ id: 'habit-a', ...daily }))
  await chooseHabit()
  await typeTitle('Read a chapter')
  expect(control()).toBeNull()
})

it('shows no control in the edit form of a sub-habit', async () => {
  await openEditForm({ ...daily, parentId: '11111111-1111-4111-8111-111111111111' })
  expect(control()).toBeNull()
})

it.each([
  ['task', { title: 'Read', frequencyUnit: null, frequencyQuantity: null }],
  ['general habit', { title: 'Read', frequencyUnit: null, frequencyQuantity: null, isGeneral: true }],
])('shows no control in the edit form of a %s', async (_kind, habit) => {
  await openEditForm(habit)
  expect(control()).toBeNull()
})
