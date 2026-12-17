import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { createHabitFormController } from '@orbit/shared/utils'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { HabitFormInteractionProvider } from '@/components/habits/habit-form-fields/habit-form-interaction'
import { HabitTimingField } from '@/components/habits/habit-form-fields/habit-timing-field'
import { RepeatReminderFields } from '@/components/habits/habit-form-fields/repeat-reminder-section'
import { useHabitForm } from '@/hooks/use-habit-form'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { i18n } from '@/lib/i18n'
import { createTokensV2 } from '@/lib/theme'
import { useAuthStore } from '@/stores/auth-store'
import { press, renderNavigation } from '../ui/navigation-render'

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

const repeating: InitialData = { title: 'Stretch', itemType: 'habit', isGeneral: true, reminderEnabled: true, repeatReminder: { intervalMinutes: 30, startAtUtc: '2026-11-13T12:00:00.000Z' } }
const dueToday: InitialData = { title: 'Call', itemType: 'task', isGeneral: false, dueDate: '2026-12-31', reminderEnabled: true }

let client: QueryClient
const loadProfile = (timeZone: string | null) => act(async () => { client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone })); await new Promise((resolve) => setTimeout(resolve, 0)) })
function textOf(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf((node as { props?: { children?: unknown } } | null)?.props?.children ?? '')
}
const mount = (element: React.ReactElement) => renderNavigation(
  <QueryClientProvider client={client}><PushNotificationsProvider><HabitFormInteractionProvider disabled={false}>{element}</HabitFormInteractionProvider></PushNotificationsProvider></QueryClientProvider>,
)
const openTimingSheet = (tree: Tree) => act(async () => {
  press(tree.hosts().find((node) => node.props.accessibilityRole === 'button' && node.findAll((child) => child.type === 'Text').some((child) => textOf(child) === en.habits.form.timingAndReminder))!)
  await Promise.resolve()
})

function ReminderStep({ initialData }: Readonly<{ initialData: InitialData }>) {
  const formHelpers = useHabitForm({ initialData })
  const flow = { advance: vi.fn(), controller: { setReminderEnabled: vi.fn() } } as unknown as Parameters<typeof useReminderKindView>[0]['flow']
  const fields = { reminderTimes: [], onReminderTimesChange: vi.fn() } as unknown as Parameters<typeof useReminderKindView>[0]['fields']
  return <>{useReminderKindView({ flow, formHelpers, fields }).free}</>
}

function TimingField({ initialData }: Readonly<{ initialData: InitialData }>) {
  const formHelpers = useHabitForm({ initialData })
  const controller = { setDueTime: vi.fn(), clearDueTime: vi.fn(), setReminderEnabled: vi.fn() } as unknown as ReturnType<typeof createHabitFormController>
  return <HabitTimingField tokens={createTokensV2()} formHelpers={formHelpers} controller={controller} reminderTimes={[]} onReminderTimesChange={vi.fn()} showError={vi.fn()} />
}

const surfaces = [
  { surface: 'reminder step', Surface: ReminderStep, open: async (_tree: Tree) => {} },
  { surface: 'timing field', Surface: TimingField, open: openTimingSheet },
]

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

  it.each(surfaces)('is disabled on the $surface until a late zone gives the account clock time', async ({ Surface, open }) => {
    const tree = mount(<Surface initialData={repeating} />)
    await open(tree)
    expect(start(tree).accessibilityState).toMatchObject({ disabled: true })
    expect(start(tree).value).toBe('')
    await loadProfile('Pacific/Auckland')
    expect(start(tree).accessibilityState).toMatchObject({ disabled: false })
    expect(start(tree).value).toBe('1:00 am')
    tree.unmount()
  })

  it.each(surfaces)('reads a null profile zone as UTC on the $surface', async ({ Surface, open }) => {
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: null }))
    const tree = mount(<Surface initialData={repeating} />)
    await open(tree)
    expect(start(tree).value).toBe('12:00 pm')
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

  it.each(surfaces)('stays on the $surface until the account day is known', async ({ Surface, open }) => {
    const tree = mount(<Surface initialData={dueToday} />)
    await open(tree)
    expect(dayBefore(tree)).not.toHaveLength(0)
    await loadProfile(null)
    expect(dayBefore(tree)).toHaveLength(0)
    tree.unmount()
  })
})
