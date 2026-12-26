import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { HabitFormInteractionProvider } from '@/components/habits/habit-form-fields/habit-form-interaction'
import { RepeatReminderFields } from '@/components/habits/habit-form-fields/repeat-reminder-fields'
import { useHabitForm } from '@/hooks/use-habit-form'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'
import { renderNavigation } from '../ui/navigation-render'

vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }))
vi.mock('expo-device', () => ({ isDevice: false }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n }),
}))

type Tree = ReturnType<typeof renderNavigation>
type InitialData = NonNullable<Parameters<typeof useHabitForm>[0]>['initialData']
interface FieldProps { value: string; accessibilityState?: { disabled?: boolean }; onChangeText: (value: string) => void }

const repeating: InitialData = { title: 'Stretch', itemType: 'habit', isGeneral: true, reminderEnabled: true, repeatReminder: { intervalMinutes: 30, startAtUtc: '2026-11-13T12:10:00.000Z' } }
const dueToday: InitialData = { title: 'Call', itemType: 'task', isGeneral: false, dueDate: '2026-12-31', reminderEnabled: true }

let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
const mount = (element: React.ReactElement) => renderNavigation(
  <QueryClientProvider client={client}><PushNotificationsProvider><HabitFormInteractionProvider disabled={false}>{element}</HabitFormInteractionProvider></PushNotificationsProvider></QueryClientProvider>,
)

function ReminderStep({ initialData }: Readonly<{ initialData: InitialData }>) {
  const formHelpers = useHabitForm({ initialData })
  const flow = { advance: vi.fn(), controller: { setReminderEnabled: vi.fn() } } as unknown as Parameters<typeof useReminderKindView>[0]['flow']
  const fields = { reminderTimes: [], onReminderTimesChange: vi.fn() } as unknown as Parameters<typeof useReminderKindView>[0]['fields']
  return <>{useReminderKindView({ flow, formHelpers, fields }).free}</>
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  useAuthStore.setState({ isAuthenticated: true })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the repeat start field on Android before the profile loads', () => {
  const start = (tree: Tree) => tree.hosts().find((node) => node.type === 'TextInput' && node.props.accessibilityLabel === en.habits.form.repeatStart)!.props as unknown as FieldProps

  it('is disabled on the reminder step until a late zone gives the account clock time', async () => {
    const tree = mount(<ReminderStep initialData={repeating} />)
    expect(start(tree).accessibilityState).toMatchObject({ disabled: true })
    expect(start(tree).value).toBe('')
    await loadProfile('Pacific/Auckland')
    expect(start(tree).accessibilityState).toMatchObject({ disabled: false })
    expect(start(tree).value).toBe('1:10 am')
    tree.unmount()
  })

  it('reads a null profile zone as UTC on the reminder step', () => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    const tree = mount(<ReminderStep initialData={repeating} />)
    expect(start(tree).value).toBe('12:10 pm')
    tree.unmount()
  })

  it('writes a typed start on the account day in the account zone', async () => {
    const value = repeating.repeatReminder!
    const onChange = vi.fn()
    const tree = mount(<RepeatReminderFields value={value} timeZone="Pacific/Auckland" onChange={onChange} />)
    await act(async () => { start(tree).onChangeText('9:00 am'); await Promise.resolve() })
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...value, startAtUtc: '2026-11-13T20:00:00.000Z' })
    tree.unmount()
  })
})

describe('the day-before reminder on Android before the profile loads', () => {
  const dayBefore = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityLabel === en.habits.form.scheduledReminderDayBefore)

  it('stays on the reminder step until the account day is known', async () => {
    const tree = mount(<ReminderStep initialData={dueToday} />)
    expect(dayBefore(tree)).not.toHaveLength(0)
    await loadProfile(null)
    expect(dayBefore(tree)).toHaveLength(0)
    tree.unmount()
  })
})
