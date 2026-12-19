import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { HabitFormFields } from '@/components/habits/habit-form-fields'
import { useHabitForm } from '@/hooks/use-habit-form'
import { useTagSelection } from '@/hooks/use-tag-selection'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('react-i18next', async (original) => ({ ...await original<object>(), useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@lodev09/react-native-true-sheet', async () => await import('@/__tests__/support/native-sheet-double'))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo', async (original) => ({ ...await original<object>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-router', () => ({ useIsFocused: () => true, useFocusEffect: () => {}, usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')

const answer = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: '07:00', subHabits: [], checklistItems: [] }
let release: () => Promise<void>
let tree: ReactTestRenderer
const control = (label: string, type = 'Pressable'): ReactTestInstance => tree.root.findAll((node) => String(node.type) === type && String(node.props.accessibilityLabel).split(', ')[0] === label)[0]!
const settle = async (change: () => void) => { await act(() => { change(); return Promise.resolve() }) }
const until = (assertion: () => void) => vi.waitFor(async () => { await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0))); assertion() })
const press = async (label: string) => { await until(() => expect(control(label).props.disabled ?? false).toBe(false)); await settle(() => { (control(label).props.onPress as () => void)() }) }
const type = async (label: string, value: string) => { await settle(() => { (control(label, 'TextInput').props.onChangeText as (text: string) => void)(value) }) }
const value = (label: string) => control(label, 'TextInput').props.value as string
const emoji = () => tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-emoji-well')[0]!.findAll((node) => String(node.type) === 'Text').map((node) => node.props.children as string).join('')
const pressTitled = (title: string) => settle(() => { (tree.root.findAll((node) => String(node.type) === 'Pressable' && node.findAll((child) => String(child.type) === 'Text' && child.props.children === title).length > 0)[0]!.props.onPress as () => void)() })
const pickerDisabled = () => Boolean(control('habits.form.emojiOpenPicker').props.disabled)

beforeEach(async () => {
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  release = () => settle(() => { answerNow() })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    if (path === API.habits.suggestSetup) { await held; return Response.json(answer) }
    if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
    if (path === API.config.get) return Response.json(createMockConfigResponse())
    return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), id: path.slice(-7) } : [])
  })
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
})

async function openEditForm() {
  const habit = createMockHabit({ id: 'habit-a', title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><PushNotificationsProvider><EditHabitModal open onClose={vi.fn()} habit={habit} /></PushNotificationsProvider></QueryClientProvider>) })
}

async function askForEmoji() {
  await press('habits.form.suggestEmoji')
  await until(() => expect(pickerDisabled()).toBe(true))
}

async function answerArrives() {
  await release()
  await until(() => expect(pickerDisabled()).toBe(false))
}

it('fills the emoji of an edit form that the person did not touch', async () => {
  await openEditForm()
  await askForEmoji()
  await answerArrives()
  await until(() => expect(emoji()).toBe('📚'))
})

it('keeps the time the person set while Orbit reads and fills the untouched emoji', async () => {
  await openEditForm()
  await askForEmoji()
  await pressTitled('habits.form.timingAndReminder')
  await type('habits.form.exactTime', '9:30 AM')
  const set = value('habits.form.exactTime')
  expect(set).toContain('9:30')
  await pressTitled('common.done')
  await until(() => expect(control('habits.form.exactTime', 'TextInput')).toBeUndefined())
  await answerArrives()
  await until(() => expect(emoji()).toBe('📚'))
  await pressTitled('habits.form.timingAndReminder')
  expect(value('habits.form.exactTime').toLowerCase()).toBe(set.toLowerCase())
})

it('keeps 2 times a week that the person picked while Orbit reads', async () => {
  await openEditForm()
  await askForEmoji()
  await press('habits.form.timesPerUnit')
  await type('habits.form.timesCount', '2')
  await answerArrives()
  expect(value('habits.form.timesCount')).toBe('2')
})

it('gives the emoji of Orbit to a person who picked one and then asks for one', async () => {
  await openEditForm()
  await press('habits.form.emojiOpenPicker')
  await press('habits.form.emoji: 🏃')
  await until(() => expect(emoji()).toBe('🏃'))
  await askForEmoji()
  await answerArrives()
  await until(() => expect(emoji()).toBe('📚'))
})

async function openNewHabit() {
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><PushNotificationsProvider><CreateHabitModal open onClose={vi.fn()} /></PushNotificationsProvider></QueryClientProvider>) })
  const habitType = () => tree.root.findAll((node) => node.props.accessibilityRole === 'radio' && String(node.props.accessibilityLabel).startsWith('habits.form.typeHabit, ') && Boolean(node.props.onPress))[0]!
  await until(() => expect(habitType()).toBeDefined())
  await settle(() => { (habitType().props.onPress as () => void)() })
  await type('habits.form.describe', 'Read')
}

it('keeps 2 times a week that the person picked in a new habit and fills the untouched emoji', async () => {
  await openNewHabit()
  await askForEmoji()
  await press('habits.form.timesPerUnit')
  await type('habits.form.timesCount', '2')
  await answerArrives()
  await until(() => expect(emoji()).toBe('📚'))
  expect(value('habits.form.timesCount')).toBe('2')
})

it('gives the emoji of Orbit to a person who picked one in a new habit and then asks for one', async () => {
  await openNewHabit()
  await press('habits.form.emojiOpenPicker')
  await press('habits.form.emoji: 🏃')
  await until(() => expect(emoji()).toBe('🏃'))
  await askForEmoji()
  await answerArrives()
  await until(() => expect(emoji()).toBe('📚'))
})

type FieldsProps = React.ComponentProps<typeof HabitFormFields>
function NewHabitFields(props: Readonly<Pick<FieldsProps, 'onSuggestSetup' | 'onPhraseOwnershipChange'>>) {
  return <HabitFormFields {...props} formHelpers={useHabitForm({ initialData: { itemType: 'habit' } })} tags={useTagSelection()} selectedGoalIds={[]} atGoalLimit={false} onToggleGoal={vi.fn()} onUpgrade={vi.fn()} reminderTimes={[]} onReminderTimesChange={vi.fn()} />
}

it('still reports the time the person set while Ask Orbit reads once the answer arrives', async () => {
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  const report = vi.fn()
  const ask = async () => { await held; return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 } }
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><PushNotificationsProvider><NewHabitFields onSuggestSetup={ask} onPhraseOwnershipChange={report} /></PushNotificationsProvider></QueryClientProvider>) })
  await type('habits.form.describe', 'Build a stronger routine')
  await press('habits.form.askAstra')
  await pressTitled('habits.form.timingAndReminder')
  await type('habits.form.exactTime', '9:30 AM')
  await settle(() => { answerNow() })
  await until(() => expect(control('habits.form.askAstra')).toBeUndefined())
  expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ chose: { dueTime: true } }))
})

const emojiMarked = () => Boolean(tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-emoji-well')[0]!.props['data-proposed'])
const scheduleMarks = () => tree.root.findAll((node) => String(node.type) === 'View' && /^proposed-(block|field|row)$/.test(String(node.props.testID)))
const proposalWhileThePerson = async (choose: () => Promise<void>) => {
  let answerNow!: () => void
  const held = new Promise<void>((resolve) => { answerNow = resolve })
  const ask = async () => { await held; return { setup: true, checklist: false, subHabits: false, checklistItems: 0, subHabitItems: 0 } }
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><PushNotificationsProvider><NewHabitFields onSuggestSetup={ask} /></PushNotificationsProvider></QueryClientProvider>) })
  await type('habits.form.describe', 'Build a stronger routine')
  await press('habits.form.askAstra')
  await choose()
  await settle(() => { answerNow() })
  await until(() => expect(control('habits.form.askAstra')).toBeUndefined())
}

it('marks only the emoji as proposed after the person picked the schedule', async () => {
  await proposalWhileThePerson(() => press('habits.form.timesPerUnit'))
  expect(scheduleMarks()).toHaveLength(0)
  expect(emojiMarked()).toBe(true)
})

it('marks only the schedule as proposed after the person picked the emoji', async () => {
  await proposalWhileThePerson(async () => {
    await press('habits.form.emojiOpenPicker')
    await press('habits.form.emoji: 🏃')
  })
  expect(scheduleMarks().length).toBeGreaterThan(0)
  expect(emojiMarked()).toBe(false)
})
