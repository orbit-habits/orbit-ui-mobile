import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { API } from '@orbit/shared/api'
import { createMockConfig, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { stubUpstream } from '@/__tests__/support/server-api'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => (await import('@/__tests__/support/server-api')).signedInCookies('account-a') }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }))

const answer = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] }
let release: () => Promise<void>
const click = (element: HTMLElement) => act(async () => { fireEvent.click(element) })
const press = async (name: string, role = 'button') => click(await screen.findByRole(role, { name }))
const type = (element: HTMLElement, value: string) => act(async () => { fireEvent.change(element, { target: { value } }) })
const picker = () => screen.getByRole('button', { name: 'habits.form.emojiOpenPicker' })
const well = () => document.querySelector('[data-emoji-well]')!

beforeEach(() => {
  useAuthStore.getState().setAuth({ userId: 'account-a', name: 'Alex', email: 'alex@example.com' })
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  release = () => act(async () => { answerNow() })
  stubUpstream(({ path }) => {
    if (path === API.habits.suggestSetup) return held.then(() => Response.json(answer))
    if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
    if (path === API.config.get) return Response.json(createMockConfig())
    return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), id: path.slice(-7) } : [])
  })
})
afterEach(() => vi.unstubAllGlobals())

async function openEditForm() {
  const habit = createMockHabit({ id: 'habit-a', title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })
  render(<QueryClientProvider client={new QueryClient()}><EditHabitModal open onOpenChange={vi.fn()} habit={habit} /></QueryClientProvider>)
  await vi.waitFor(() => expect(screen.getByRole('button', { name: 'habits.form.suggestEmoji' })).toBeEnabled())
}

async function askForEmoji() {
  await press('habits.form.suggestEmoji')
  await vi.waitFor(() => expect(picker()).toBeDisabled())
}

async function answerArrives() {
  await release()
  await vi.waitFor(() => expect(picker()).toBeEnabled())
}

it('fills the emoji of an edit form that the person did not touch', async () => {
  await openEditForm()
  await askForEmoji()
  await answerArrives()
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
})

async function openTiming() {
  await click(screen.getByRole('button', { name: /^habits.form.timingAndReminder/ }))
  return screen.findByRole<HTMLInputElement>('textbox', { name: 'habits.form.exactTime' })
}

it('keeps the time the person set while Orbit reads and fills the untouched emoji', async () => {
  await openEditForm()
  await askForEmoji()
  const time = await openTiming()
  await type(time, '9:30 AM')
  const set = time.value
  expect(set).toContain('9:30')
  await press('common.done')
  await vi.waitFor(() => expect(screen.queryByRole('textbox', { name: 'habits.form.exactTime' })).toBeNull())
  await answerArrives()
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
  expect((await openTiming()).value.toLowerCase()).toBe(set.toLowerCase())
})

it('keeps 2 times a week that the person picked while Orbit reads', async () => {
  await openEditForm()
  await askForEmoji()
  await press('habits.form.timesPerUnit', 'radio')
  const count = screen.getByRole('spinbutton', { name: 'habits.form.timesCount' })
  await type(count, '2')
  await answerArrives()
  expect(count).toHaveValue(2)
  expect(screen.getByRole('radio', { name: 'habits.form.timesPerUnit' })).toBeChecked()
})

it('gives the emoji of Orbit to a person who picked one and then asks for one', async () => {
  await openEditForm()
  await press('habits.form.emojiOpenPicker')
  await click((await screen.findAllByRole('option', { name: 'habits.form.emoji: 🏃' }))[0]!)
  await vi.waitFor(() => expect(well()).toHaveTextContent('🏃'))
  await askForEmoji()
  await answerArrives()
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
})

async function openNewHabit() {
  render(<QueryClientProvider client={new QueryClient()}><CreateHabitModal open onOpenChange={vi.fn()} /></QueryClientProvider>)
  await click(await screen.findByRole('radio', { name: /^habits.form.typeHabit(?!Hint)/ }))
  await type(screen.getByRole('textbox', { name: 'habits.form.describe' }), 'Read')
}

it('keeps 2 times a week that the person picked in a new habit and fills the untouched emoji', async () => {
  await openNewHabit()
  await askForEmoji()
  await press('habits.form.timesPerUnit', 'radio')
  const count = screen.getByRole('spinbutton', { name: 'habits.form.timesCount' })
  await type(count, '2')
  await answerArrives()
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
  expect(count).toHaveValue(2)
  expect(screen.getByRole('radio', { name: 'habits.form.timesPerUnit' })).toBeChecked()
})

it('gives the emoji of Orbit to a person who picked one in a new habit and then asks for one', async () => {
  await openNewHabit()
  await press('habits.form.emojiOpenPicker')
  await click((await screen.findAllByRole('option', { name: 'habits.form.emoji: 🏃' }))[0]!)
  await vi.waitFor(() => expect(well()).toHaveTextContent('🏃'))
  await askForEmoji()
  await answerArrives()
  await vi.waitFor(() => expect(well()).toHaveTextContent('📚'))
})

type FieldsProps = React.ComponentProps<typeof HabitFormFields>
function NewHabitFields(props: Readonly<Pick<FieldsProps, 'onSuggestSetup' | 'onPhraseOwnershipChange'>>) {
  return <HabitFormFields {...props} formHelpers={useHabitForm({ initialData: { itemType: 'habit' } })} tags={useTagSelection()} selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} reminderTimes={[]} onReminderTimesChange={vi.fn()} />
}

it('still reports the time the person set while Ask Orbit reads once the answer arrives', async () => {
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  const report = vi.fn()
  const ask = async () => { await held; return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 } }
  render(<QueryClientProvider client={new QueryClient()}><NewHabitFields onSuggestSetup={ask} onPhraseOwnershipChange={report} /></QueryClientProvider>)
  await type(screen.getByRole('textbox', { name: 'habits.form.describe' }), 'Build a stronger routine')
  await press('habits.form.askAstra')
  await type(await openTiming(), '9:30 AM')
  await act(async () => { answerNow() })
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'habits.form.askAstra' })).toBeNull())
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ chose: { dueTime: true } }))
})

const scheduleMarks = () => document.querySelectorAll('fieldset[data-proposed]')
const proposalWhileThePerson = async (choose: () => Promise<void>) => {
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  const ask = async () => { await held; return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 } }
  render(<QueryClientProvider client={new QueryClient()}><NewHabitFields onSuggestSetup={ask} /></QueryClientProvider>)
  await type(screen.getByRole('textbox', { name: 'habits.form.describe' }), 'Build a stronger routine')
  await press('habits.form.askAstra')
  await choose()
  await act(async () => { answerNow() })
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'habits.form.askAstra' })).toBeNull())
}

it('marks only the emoji as proposed after the person picked the schedule', async () => {
  await proposalWhileThePerson(() => press('habits.form.timesPerUnit', 'radio'))
  expect(scheduleMarks()).toHaveLength(0)
  expect(well()).toHaveAttribute('data-proposed')
})

it('marks only the schedule as proposed after the person picked the emoji', async () => {
  await proposalWhileThePerson(async () => {
    await press('habits.form.emojiOpenPicker')
    await click((await screen.findAllByRole('option', { name: 'habits.form.emoji: 🏃' }))[0]!)
  })
  expect(scheduleMarks().length).toBeGreaterThan(0)
  expect(well()).not.toHaveAttribute('data-proposed')
})
