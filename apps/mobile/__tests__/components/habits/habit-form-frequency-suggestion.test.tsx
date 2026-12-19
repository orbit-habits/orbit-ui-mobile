import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, it, vi } from 'vitest'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { API } from '@orbit/shared/api'
import { createMockConfigResponse, createMockHabit, createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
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

const answer = { emoji: '📚', frequencyUnit: 'Week', frequencyQuantity: 3, days: [], isFlexible: true, flexibleTarget: 3, dueTime: '07:00', subHabits: [], checklistItems: [] }
const daily = { title: 'Read', frequencyUnit: 'Day' as const, frequencyQuantity: 1, dueTime: '08:00' }
let saved: Partial<NormalizedHabit> = daily
let tree: ReactTestRenderer

const controls = (label: string, type = 'Pressable'): ReactTestInstance[] => tree.root.findAll((node) => String(node.type) === type && String(node.props.accessibilityLabel).split(', ')[0] === label)
const control = (label: string, type = 'Pressable') => controls(label, type)[0]!
const suggestion = () => control('habits.form.askAstra')
const settle = async (change: () => void) => { await act(() => { change(); return Promise.resolve() }) }
const until = (assertion: () => void) => vi.waitFor(async () => { await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0))); assertion() })
const press = async (label: string) => { await until(() => expect(control(label).props.disabled ?? false).toBe(false)); await settle(() => { (control(label).props.onPress as () => void)() }) }
const pressTitled = (title: string) => settle(() => { (tree.root.findAll((node) => String(node.type) === 'Pressable' && node.findAll((child) => String(child.type) === 'Text' && child.props.children === title).length > 0)[0]!.props.onPress as () => void)() })
const value = (label: string) => control(label, 'TextInput').props.value as string
const titleField = () => [...controls('habits.form.describe', 'TextInput'), ...controls('habits.form.taskDescribe', 'TextInput')][0]!
const typeTitle = (title: string) => settle(() => { (titleField().props.onChangeText as (text: string) => void)(title) })

function reply(input: RequestInfo | URL): Response {
  const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
  if (path === API.habits.suggestSetup) return Response.json(answer)
  if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
  if (path === API.config.get) return Response.json(createMockConfigResponse())
  return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), ...saved, id: path.slice(-7) } : [])
}

beforeEach(async () => {
  saved = daily
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => Promise.resolve(reply(input)))
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
})

async function mount(modal: React.ReactNode) {
  await settle(() => { tree = create(<QueryClientProvider client={new QueryClient()}><PushNotificationsProvider>{modal}</PushNotificationsProvider></QueryClientProvider>) })
  await until(() => expect(titleField()).toBeDefined())
}

const openCreateForm = (parentHabit?: NormalizedHabit) => mount(<CreateHabitModal open onClose={vi.fn()} parentHabit={parentHabit} />)

async function openEditForm(habit: Partial<NormalizedHabit> = daily) {
  saved = habit
  await mount(<EditHabitModal open onClose={vi.fn()} habit={createMockHabit({ id: 'habit-a', ...habit })} />)
  await until(() => expect(control('habits.form.suggestEmoji').props.disabled ?? false).toBe(false))
}

it('offers the frequency in the create form of a habit with a title and the default schedule', async () => {
  await openCreateForm()
  await press('habits.form.typeHabit')
  expect(suggestion()).toBeUndefined()
  await typeTitle('Read')
  expect(suggestion()).toBeDefined()
})

it('offers the frequency in the edit form, proposes it on a press and keeps the saved time', async () => {
  await openEditForm()
  await press('habits.form.askAstra')
  await until(() => expect(value('habits.form.timesCount')).toBe('3'))
  await until(() => expect(suggestion()).toBeUndefined())
  await pressTitled('habits.form.timingAndReminder')
  expect(value('habits.form.exactTime')).toMatch(/0?8:00/)
})

it('hides the control once the person chooses the schedule by hand', async () => {
  await openEditForm()
  expect(suggestion()).toBeDefined()
  await press('habits.form.timesPerUnit')
  expect(suggestion()).toBeUndefined()
})

it('shows no control in the create form of a task', async () => {
  await openCreateForm()
  await typeTitle('Read')
  expect(suggestion()).toBeUndefined()
})

it('shows no control in a sub-habit form', async () => {
  await openCreateForm(createMockHabit({ id: 'habit-a', ...daily }))
  await press('habits.form.typeHabit')
  await typeTitle('Read a chapter')
  expect(suggestion()).toBeUndefined()
})

it('shows no control in the edit form of a sub-habit', async () => {
  await openEditForm({ ...daily, parentId: '11111111-1111-4111-8111-111111111111' })
  expect(suggestion()).toBeUndefined()
})

it.each([
  ['task', { title: 'Read', frequencyUnit: null, frequencyQuantity: null }],
  ['general habit', { title: 'Read', frequencyUnit: null, frequencyQuantity: null, isGeneral: true }],
])('shows no control in the edit form of a %s', async (_kind, habit) => {
  await openEditForm(habit)
  expect(suggestion()).toBeUndefined()
})
