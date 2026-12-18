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
import type { HabitFormHelpers } from '@/hooks/use-habit-form'
import { setToken } from '@/lib/secure-store'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('react-i18next', async (original) => ({ ...await original<object>(), useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }))
vi.mock('@lodev09/react-native-true-sheet', async () => await import('@/__tests__/support/native-sheet-double'))
vi.mock('expo-crypto', () => ({ randomUUID: () => crypto.randomUUID() }))
vi.mock('expo', async (original) => ({ ...await original<object>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-router', () => ({ useIsFocused: () => true, useFocusEffect: () => {}, usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
const { act, create } = require('react-test-renderer') as typeof import('react-test-renderer')

const daily = { emoji: '📚', frequencyUnit: 'Day', frequencyQuantity: 1, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] }
let release: (answer?: object) => Promise<void>
let tree: ReactTestRenderer
const control = (label: string, type = 'Pressable'): ReactTestInstance => tree.root.findAll((node) => String(node.type) === type && String(node.props.accessibilityLabel).split(', ')[0] === label)[0]!
const settle = async (change: () => void) => { await act(() => { change(); return Promise.resolve() }) }
const until = (assertion: () => void) => vi.waitFor(async () => { await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0))); assertion() })
const press = async (label: string) => { await until(() => expect(control(label).props.disabled ?? false).toBe(false)); await settle(() => { (control(label).props.onPress as () => void)() }) }
const views = (match: (testID: string) => boolean) => tree.root.findAll((node) => String(node.type) === 'View' && match(String(node.props.testID)))
const emoji = () => views((testID) => testID === 'habit-emoji-well')[0]!.findAll((node) => String(node.type) === 'Text').map((node) => node.props.children as string).join('')
const count = () => control('habits.form.timesCount', 'TextInput').props.value as string
const wrap = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
const createForm = <CreateHabitModal open onClose={vi.fn()} initialTitle="Read" />

const removeRepeat = async () => { await press('habits.form.typeHabit'); await settle(() => { (tree.root.findAllByType(HabitFormFields)[0]!.props.formHelpers as HabitFormHelpers).setOneTime() }) }
const chooseTwiceAWeek = async () => { await press('habits.form.timesPerUnit'); await settle(() => { (control('habits.form.timesCount', 'TextInput').props.onChangeText as (value: string) => void)('2') }) }

beforeEach(async () => {
  let answerWith!: (answer: object) => void
  const held = new Promise<object>((resolve) => { answerWith = resolve })
  release = (answer = daily) => settle(() => { answerWith(answer) })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    if (path === API.habits.suggestSetup) return Response.json(await held)
    if (path === API.profile.get) return Response.json(createMockProfile({ hasProAccess: true }))
    if (path === API.config.get) return Response.json(createMockConfigResponse())
    return Response.json(path.includes('/habit-') ? { ...makeHabitDetail(), id: path.slice(-7) } : [])
  })
  await setToken('access-token')
  useAuthStore.setState({ user: { userId: 'user-1', name: 'Ada', email: 'ada@example.com' }, sessionPhase: 'signed-in', isAuthenticated: true, isLoading: false, expiresAt: null })
})

async function chooseWhileOrbitReads(form: React.ReactElement) {
  await settle(() => { tree = create(wrap(form)) })
  await removeRepeat()
  await press('habits.form.askAstra')
  await chooseTwiceAWeek()
  await release()
  await until(() => expect(control('habits.form.emojiOpenPicker').props.disabled ?? false).toBe(false))
  expect(count()).toBe('2')
}

it('keeps 2 times a week in the create form, leaves it unmarked and fills the untouched emoji', async () => {
  await chooseWhileOrbitReads(createForm)
  await until(() => expect(emoji()).toBe('📚'))
  expect(views((testID) => testID.startsWith('proposed-'))).toHaveLength(0)
})

it('keeps 2 times a week in the edit form', async () => {
  await chooseWhileOrbitReads(<EditHabitModal open onClose={vi.fn()} habit={createMockHabit({ id: 'habit-a', title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1 })} />)
})

it('keeps the emoji picked before asking until the person asks Orbit for one', async () => {
  await settle(() => { tree = create(wrap(createForm)) })
  await removeRepeat()
  await press('habits.form.emojiOpenPicker')
  await press('habits.form.emoji: 🏃')
  await until(() => expect(emoji()).toBe('🏃'))
  await press('habits.form.askAstra')
  await release()
  expect(emoji()).toBe('🏃')
  await press('habits.form.suggestEmoji')
  await until(() => expect(emoji()).toBe('📚'))
})
