import { useState, type ReactNode } from 'react'
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native'
import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import type { ScheduledReminderTime } from '@orbit/shared/types/habit'
import { useReminderKindView } from '@/components/habits/guided/reminder-kind-step'
import { HabitFormInteractionProvider } from '@/components/habits/habit-form-fields/habit-form-interaction'
import { SetTimeReminders } from '@/components/habits/habit-form-fields/set-time-reminders'
import { PaperScope } from '@/components/kit/paper'
import { useHabitForm } from '@/hooks/use-habit-form'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { i18n } from '@/lib/i18n'
import { createTokensV2 } from '@/lib/theme'
import { PaperThemeProvider } from '@/lib/theme-provider'
import { useAppTheme } from '@/lib/use-app-theme'
import { useAuthStore } from '@/stores/auth-store'
import { press, renderNavigation } from '../../ui/navigation-render'

vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }))
vi.mock('expo-device', () => ({ isDevice: false }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n }),
}))

type InitialData = NonNullable<Parameters<typeof useHabitForm>[0]>['initialData']
type StepInput = Parameters<typeof useReminderKindView>[0]
type Tree = ReturnType<typeof renderNavigation>
interface FieldProps { onChangeText: (value: string) => void; onSubmitEditing?: () => void; value: string }
interface RulerProps { onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => void }

const form = en.habits.form
const kinds = en.habits.flow.reminderKind
const RUN: InitialData = { title: 'Run', itemType: 'habit', isGeneral: false, frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-12-31', dueTime: '18:00', reminderEnabled: true }
const FULL_OFFSETS = Array.from({ length: 15 }, (_, index) => (15 - index) * 7)

let client: QueryClient
const held: { form?: ReturnType<typeof useHabitForm>['form']; offsets: number[] } = { offsets: [] }
const formValue = (name: 'repeatReminder' | 'scheduledReminders') => held.form!.getValues(name)

function Step({ initialData, offsets }: Readonly<{ initialData: InitialData; offsets: number[] }>) {
  const formHelpers = useHabitForm({ initialData })
  const [reminderTimes, setReminderTimes] = useState(offsets)
  held.form = formHelpers.form
  held.offsets = reminderTimes
  const flow = { advance: vi.fn(), controller: { setReminderEnabled: vi.fn() } } as unknown as StepInput['flow']
  const fields = { reminderTimes, onReminderTimesChange: setReminderTimes } as unknown as StepInput['fields']
  const view = useReminderKindView({ flow, formHelpers, fields })
  return <PaperScope tone="flip">{view.options}{view.free}</PaperScope>
}

const mount = (element: React.ReactElement) => renderNavigation(
  <QueryClientProvider client={client}><PushNotificationsProvider><HabitFormInteractionProvider disabled={false}>{element}</HabitFormInteractionProvider></PushNotificationsProvider></QueryClientProvider>,
)
const openStep = (initialData: InitialData = {}, offsets = [15, 0]) => mount(<Step initialData={{ ...RUN, ...initialData }} offsets={offsets} />)

function openList({ offsets = [15, 0], clocks = [] }: { offsets?: number[]; clocks?: ScheduledReminderTime[] }) {
  const calls = { onOffsetsChange: vi.fn(), onClocksChange: vi.fn(), onRefuse: vi.fn() }
  return { tree: mount(<SetTimeReminders hasTime offsets={offsets} clocks={clocks} hideDayBefore={false} {...calls} />), ...calls }
}

const withRole = (tree: Tree, role: string) => tree.hosts().filter((node) => node.props.accessibilityRole === role && typeof node.props.onPress === 'function')
const names = (nodes: ReturnType<typeof withRole>) => nodes.map((node) => node.props.accessibilityLabel)
const named = (tree: Tree, role: string, name: string) => {
  const found = withRole(tree, role).find((node) => node.props.accessibilityLabel === name)
  if (!found) throw new Error(`no ${role} named ${name}; found: ${names(withRole(tree, role)).join(' | ')}`)
  return found
}
const on = (tree: Tree) => names(withRole(tree, 'checkbox').filter((node) => node.props.accessibilityState?.checked))
const reads = (tree: Tree, text: string) => tree.hosts().some((node) => node.type === 'Text' && node.props.children === text)
const tap = (tree: Tree, role: string, name: string) => act(async () => { press(named(tree, role, name)); await Promise.resolve() })
const fields = (tree: Tree, label: string) => tree.hosts().filter((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label).map((node) => node.props as unknown as FieldProps)
const write = (tree: Tree, label: string, value: string) => act(async () => { fields(tree, label)[0]!.onChangeText(value); await Promise.resolve() })
const slideOn = (tree: Tree, label: string) => act(async () => {
  const ruler = tree.hosts().find((node) => node.props.accessibilityRole === 'adjustable' && node.props.accessibilityLabel === label)!
  ;(ruler.props as unknown as RulerProps).onAccessibilityAction({ nativeEvent: { actionName: 'increment' } })
  await Promise.resolve()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  useAuthStore.setState({ isAuthenticated: true })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', uses24HourClock: true }))
})
afterEach(() => { client.clear(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('the reminders at set times on the phone', () => {
  it.each([['en', en], ['pt-BR', ptBR]] as const)('reads each reminder as one answer, with the chosen ones on, in %s', async (locale, messages) => {
    await i18n.changeLanguage(locale)
    client.setQueryData(profileKeys.detail(), createMockProfile({ timeZone: 'UTC', uses24HourClock: true, language: locale }))
    const tree = openStep()
    const words = messages.habits.form
    expect(names(withRole(tree, 'checkbox'))).toEqual([
      words.reminderAtTime, words.reminder5min, words.reminder10min, words.reminder15min, words.reminder30min, words.reminder1hour, words.reminder2hours, words.reminder6hours, words.reminder12hours, words.reminder1day,
      words.reminder5minAfter, words.reminder15minAfter, words.reminder30minAfter, words.reminder1hourAfter,
    ])
    expect(on(tree)).toEqual([words.reminderAtTime, words.reminder15min])
    expect(named(tree, 'radio', messages.habits.flow.reminderKind.scheduled).props.accessibilityState?.checked).toBe(true)
    tree.unmount()
  })

  it('turns a reminder on and off with one tap, and keeps the one that went off in the list', async () => {
    const tree = openStep({ scheduledReminders: [{ when: 'day_before', time: '20:00' }] }, [45, 0])
    expect(on(tree)).toEqual([form.reminderAtTime, '45 min before', 'Day before at 20:00'])
    await tap(tree, 'checkbox', form.reminder30min)
    expect(held.offsets).toEqual([45, 30, 0])
    await tap(tree, 'checkbox', '45 min before')
    await tap(tree, 'checkbox', 'Day before at 20:00')
    expect(held.offsets).toEqual([30, 0])
    expect(formValue('scheduledReminders')).toEqual([])
    expect(named(tree, 'checkbox', '45 min before').props.accessibilityState?.checked).toBe(false)
    await tap(tree, 'checkbox', 'Day before at 20:00')
    expect(formValue('scheduledReminders')).toEqual([{ when: 'day_before', time: '20:00' }])
    tree.unmount()
  })

  it('keeps the last reminder on and says why', async () => {
    const tree = openStep()
    expect(reads(tree, form.reminderLastRequired)).toBe(false)
    await tap(tree, 'checkbox', form.reminder15min)
    expect(reads(tree, form.reminderLastRequired)).toBe(true)
    await tap(tree, 'checkbox', form.reminderAtTime)
    expect(held.offsets).toEqual([0])
    expect(on(tree)).toEqual([form.reminderAtTime])
    tree.unmount()
  })

  it('says the limit of a habit and offers no other reminder there', () => {
    const { tree } = openList({ offsets: FULL_OFFSETS })
    const isOff = (role: string, name: string) => tree.hosts().find((node) => node.props.accessibilityRole === role && node.props.accessibilityLabel === name)!.props.accessibilityState?.disabled ?? false
    expect(reads(tree, 'Maximum 15 reminders')).toBe(true)
    expect(isOff('checkbox', form.reminderAtTime)).toBe(true)
    expect(isOff('checkbox', '105 min before')).toBe(false)
    expect(isOff('button', form.reminderAddOffset)).toBe(true)
    expect(isOff('button', form.reminderAddClock)).toBe(true)
    tree.unmount()
  })

  it('says the limit of the clock reminders and still offers another interval', () => {
    const { tree } = openList({ clocks: ['08:00', '09:00', '10:00', '11:00', '12:00'].map((time) => ({ when: 'same_day', time })) })
    const state = (name: string) => tree.hosts().find((node) => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === name)!.props.accessibilityState
    expect(reads(tree, form.scheduledReminderMax)).toBe(true)
    expect(state(form.reminderAddClock)?.disabled).toBe(true)
    expect(state(form.reminderAddOffset)?.disabled).toBeUndefined()
    tree.unmount()
  })
})

describe('the two tools on the phone', () => {
  it('adds an interval with one tap and closes', async () => {
    const tree = openStep()
    await tap(tree, 'button', form.reminderAddOffset)
    expect(named(tree, 'button', form.reminderAddOffset).props.accessibilityState).toMatchObject({ expanded: true })
    await write(tree, form.reminderCustomLabel, '2')
    await tap(tree, 'button', form.reminderMore)
    await tap(tree, 'radio', form.reminderUnitHours)
    await tap(tree, 'radio', form.reminderAfter)
    await tap(tree, 'button', en.common.add)
    expect(held.offsets).toEqual([15, 0, -180])
    expect(on(tree)).toEqual([form.reminderAtTime, form.reminder15min, '3 hours after'])
    expect(fields(tree, form.reminderCustomLabel)).toEqual([])
    tree.unmount()
  })

  it.each(['1,5', '1.5'])('takes "%s" hours as one hour and a half', async (typed) => {
    const tree = openStep()
    await tap(tree, 'button', form.reminderAddOffset)
    await write(tree, form.reminderCustomLabel, typed)
    expect(fields(tree, form.reminderCustomLabel)[0]!.value).toBe(typed)
    await tap(tree, 'radio', form.reminderUnitHours)
    await tap(tree, 'button', en.common.add)
    expect(held.offsets).toEqual([90, 15, 0])
    tree.unmount()
  })

  it('adds from the keyboard of the number', async () => {
    const tree = openStep()
    await tap(tree, 'button', form.reminderAddOffset)
    await act(async () => { fields(tree, form.reminderCustomLabel)[0]!.onSubmitEditing!(); await Promise.resolve() })
    expect(held.offsets).toEqual([45, 15, 0])
    tree.unmount()
  })

  it.each(['8', ''])('refuses "%s" days, says why and keeps the tool open', async (typed) => {
    const { tree, onOffsetsChange, onRefuse } = openList({})
    await tap(tree, 'button', form.reminderAddOffset)
    await write(tree, form.reminderCustomLabel, typed)
    await tap(tree, 'radio', form.reminderUnitDays)
    await tap(tree, 'button', en.common.add)
    expect(onRefuse).toHaveBeenCalledExactlyOnceWith(form.invalidRelativeReminder)
    expect(onOffsetsChange).not.toHaveBeenCalled()
    expect(fields(tree, form.reminderCustomLabel)[0]!.value).toBe(typed)
    tree.unmount()
  })

  it('adds the day before at a half hour of the ruler', async () => {
    const tree = openStep()
    await tap(tree, 'button', form.reminderAddClock)
    await tap(tree, 'radio', form.scheduledReminderDayBefore)
    await slideOn(tree, form.scheduledReminderTime)
    await tap(tree, 'button', en.common.add)
    expect(formValue('scheduledReminders')).toEqual([{ when: 'day_before', time: '20:30' }])
    expect(on(tree)).toEqual([form.reminderAtTime, form.reminder15min, 'Day before at 20:30'])
    tree.unmount()
  })

  it('takes an exact time from the field', async () => {
    const tree = openStep()
    await tap(tree, 'button', form.reminderAddClock)
    await tap(tree, 'checkbox', en.habits.flow.time.freeLabel)
    await write(tree, form.scheduledReminderTime, '21:10')
    await tap(tree, 'button', en.common.add)
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '21:10' }])
    tree.unmount()
  })

  it('refuses a clock time that the habit has already', async () => {
    const { tree, onClocksChange, onRefuse } = openList({ clocks: [{ when: 'same_day', time: '20:00' }] })
    await tap(tree, 'button', form.reminderAddClock)
    await tap(tree, 'button', en.common.add)
    expect(onRefuse).toHaveBeenCalledExactlyOnceWith(form.duplicateScheduledReminder)
    expect(onClocksChange).not.toHaveBeenCalled()
    tree.unmount()
  })
})

describe('the rules of each kind of habit on the phone', () => {
  it('offers an undated habit no reminder at a set time', () => {
    const tree = openStep({ isGeneral: true, dueDate: '', dueTime: '' })
    expect(names(withRole(tree, 'radio'))).toEqual([kinds.repeat, en.habits.flow.reminder.no])
    expect(withRole(tree, 'checkbox')).toEqual([])
    expect(names(withRole(tree, 'button'))).not.toContain(form.reminderAddClock)
    tree.unmount()
  })

  it('offers a habit with no time clock reminders only', async () => {
    const tree = openStep({ dueTime: '' })
    expect(names(withRole(tree, 'checkbox'))).not.toContain(form.reminder15min)
    expect(names(withRole(tree, 'button'))).not.toContain(form.reminderAddOffset)
    expect(named(tree, 'button', form.reminderAddClock).props.accessibilityState).toMatchObject({ expanded: true })
    await tap(tree, 'button', en.common.add)
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '20:00' }])
    expect(names(withRole(tree, 'checkbox'))).toEqual(['Same day at 20:00'])
    tree.unmount()
  })

  it.each([
    ['a task that is due today', { itemType: 'task', dueDate: '2026-12-31' }, false],
    ['a task that is due tomorrow', { itemType: 'task', dueDate: '2027-01-01' }, true],
    ['a habit that starts today', { itemType: 'habit', dueDate: '2026-12-31' }, true],
  ] as const)('offers the day before to %s: %s', async (_, initialData, offered) => {
    const tree = openStep(initialData)
    await tap(tree, 'button', form.reminderAddClock)
    expect(names(withRole(tree, 'radio')).includes(form.scheduledReminderDayBefore)).toBe(offered)
    await tap(tree, 'button', en.common.add)
    expect(formValue('scheduledReminders')).toEqual([{ when: 'same_day', time: '20:00' }])
    tree.unmount()
  })
})

describe('a reminder that comes several times on the phone', () => {
  it('replaces the set times, and the set times come back with their default', async () => {
    const tree = openStep({ scheduledReminders: [{ when: 'same_day', time: '20:00' }] }, [30])
    await tap(tree, 'radio', kinds.repeat)
    expect(held.offsets).toEqual([])
    expect(formValue('scheduledReminders')).toEqual([])
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 30, startAtUtc: '2026-12-31T12:00:00.000Z' })
    await tap(tree, 'radio', kinds.scheduled)
    expect(formValue('repeatReminder')).toBeNull()
    expect(held.offsets).toEqual([0, 15])
    tree.unmount()
  })

  it('holds the interval, the start and the two active hours', async () => {
    const tree = openStep()
    await tap(tree, 'radio', kinds.repeat)
    await tap(tree, 'radio', '2 hours')
    await slideOn(tree, form.repeatStart)
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 120, startAtUtc: '2026-12-31T12:30:00.000Z' })
    expect(on(tree)).toEqual([form.repeatAllDay])
    expect(fields(tree, form.repeatActiveStart)).toEqual([])
    await tap(tree, 'checkbox', form.repeatAllDay)
    expect(formValue('repeatReminder')).toMatchObject({ activeStart: '', activeEnd: '' })
    await write(tree, form.repeatActiveStart, '09:15')
    await write(tree, form.repeatActiveEnd, '22:00')
    expect(formValue('repeatReminder')).toMatchObject({ intervalMinutes: 120, activeStart: '09:15', activeEnd: '22:00' })
    await tap(tree, 'checkbox', form.repeatAllDay)
    expect(formValue('repeatReminder')).toMatchObject({ activeStart: null, activeEnd: null })
    tree.unmount()
  })
})

describe('the colours on the paper of the answers', () => {
  function InTheme({ mode, children }: Readonly<{ mode: 'dark' | 'light'; children: ReactNode }>) {
    return <PaperThemeProvider theme={{ ...useAppTheme(), savedTheme: mode }} paper={mode}>{children}</PaperThemeProvider>
  }
  const inks = (tree: Tree) => new Set(tree.hosts().filter((node) => node.type === 'Text' || node.type === 'TextInput').map((node) => StyleSheet.flatten(node.props.style as StyleProp<TextStyle>).color))

  it.each([['dark', 'light'], ['light', 'dark']] as const)('writes each text with an ink of the opposite paper in the %s theme', async (themeMode, paper) => {
    const tokens = createTokensV2('orange', paper)
    const tree = mount(<InTheme mode={themeMode}><Step initialData={RUN} offsets={[15, 0]} /></InTheme>)
    const seen = [inks(tree)]
    await tap(tree, 'button', form.reminderAddOffset)
    seen.push(inks(tree))
    await tap(tree, 'button', form.reminderAddClock)
    seen.push(inks(tree))
    await tap(tree, 'radio', kinds.repeat)
    await tap(tree, 'checkbox', form.repeatAllDay)
    seen.push(inks(tree))
    for (const colors of seen) {
      expect(colors).toContain(tokens.fg1)
      expect([...colors].filter((color) => color !== undefined && ![tokens.bg, tokens.fg1, tokens.fg2, tokens.fg3].includes(color as string))).toEqual([])
    }
    tree.unmount()
  })
})
