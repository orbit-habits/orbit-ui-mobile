import { Profiler, type ReactElement } from 'react'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { StyleSheet } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { profileKeys } from '@orbit/shared/query'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { DateField } from '@/components/ui/date-field'
import { RadioRow } from '@/components/ui/select-check'
import type { TFunction } from 'i18next'
import { pickListBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { CalendarTimeGrid } from '@/app/(tabs)/calendar/_components/calendar-time-grid'
import { AnswerBlock } from '@/components/chat/answer-block'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { HabitEmojiSelector } from '@/components/habits/habit-form-fields/habit-emoji-selector'
import { ScheduledReminderSection } from '@/components/habits/habit-form-fields/scheduled-reminder-section'
import { createStyles } from '@/components/habits/habit-form-fields/styles'
import { shownIconColor } from '@/__tests__/support/press-feedback'
import { createTokensV2 } from '@/lib/theme'

vi.unmock('@/components/ui/date-field')

const tokens = createTokensV2('purple', 'dark')
type Paint = { color?: string; borderColor?: string; backgroundColor?: string; opacity?: number }
const styleOf = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) as Paint
const hostsOf = (node: ReactTestInstance, type: string) => node.findAll((found) => String(found.type) === type)
const slotOf = (node: ReactTestInstance, slot: string) => hostsOf(node, 'View').find((found) => found.props['data-slot'] === slot)!

async function profiled(element: ReactElement) {
  let tree!: ReactTestRenderer
  const commits = { count: 0 }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile({ weekStartDay: 0 }))
  await act(() => { tree = create(<QueryClientProvider client={client}><Profiler id="control" onRender={() => { commits.count += 1 }}>{element}</Profiler></QueryClientProvider>) })
  return { tree, commits }
}

async function pressCommits(host: ReactTestInstance, commits: { count: number }, held: () => void) {
  const before = commits.count
  await act(() => { (host.props.onPressIn as () => void)() })
  held()
  await act(() => { (host.props.onPressOut as () => void)() })
  return commits.count - before
}

describe('MotionPressable function child press paint', () => {
  it('lights the empty date field on press with no render', async () => {
    const { tree, commits } = await profiled(<DateField value="" onChange={vi.fn()} />)
    const host = hostsOf(tree.root, 'Pressable')[0]!
    expect(await pressCommits(host, commits, () => {})).toBe(0)
    const text = () => styleOf(hostsOf(host, 'Text')[0]!).color
    const fill = () => styleOf(hostsOf(host, 'View').find((node) => node.props.pointerEvents === 'none' && node.props.accessible === false)!).opacity
    const icons = () => [styleOf(slotOf(host, 'press-rest')).opacity, styleOf(slotOf(host, 'press-down')).opacity]
    expect([text(), fill(), ...icons()]).toEqual([tokens.fg3, 0, 1, 0])
    await pressCommits(host, commits, () => { expect([text(), fill(), ...icons()]).toEqual([tokens.fg2, 1, 0, 1]) })
    expect([text(), fill(), ...icons()]).toEqual([tokens.fg3, 0, 1, 0])
    await act(() => tree.update(<></>))
  })

  it('lights the radio row on press with no render', async () => {
    const { tree, commits } = await profiled(<RadioRow label="Daily" description="Every day" onSelect={vi.fn()} />)
    const host = hostsOf(tree.root, 'Pressable')[0]!
    const description = () => styleOf(hostsOf(host, 'Text').find((node) => node.props.children === 'Every day')!).color
    const ring = () => styleOf(hostsOf(host, 'View').find((node) => node.props['data-slot'] === 'list-row-trailing')!).borderColor
    expect([description(), ring()]).toEqual([tokens.fg3, tokens.trackEmpty])
    expect(await pressCommits(host, commits, () => { expect([description(), ring()]).toEqual([tokens.fg2, tokens.fg3]) })).toBe(0)
    expect([description(), ring()]).toEqual([tokens.fg3, tokens.trackEmpty])
    await act(() => tree.update(<></>))
  })
})

const day = { date: new Date('2025-01-06T00:00:00'), dateStr: '2025-01-06', isToday: false, isFuture: false }
const entry = { habitId: '1', title: 'Meditate', status: 'upcoming' as const, isBadHabit: false, dueTime: '09:00', isOneTime: false }
const grid = <CalendarTimeGrid columns={[day]} dayMap={new Map([[day.dateStr, [entry]]])} onSelectDay={vi.fn()} displayTime={(time) => time} language="en"
  allDayLabel="Any time" nowLabel="Now" isLoading={false} t={((key: string) => key) as unknown as TFunction} tokens={tokens} timeZone="UTC" />
const textIn = (host: ReactTestInstance, text: string) => styleOf(hostsOf(host, 'Text').find((node) => node.props.children === text)!).color
const fillIn = (host: ReactTestInstance, prop: string, value: string) => styleOf(hostsOf(host, 'View').find((node) => node.props[prop] === value)!).backgroundColor

const controls: readonly Readonly<{ name: string; element: ReactElement; control: (props: Record<string, unknown>) => boolean; painted: (host: ReactTestInstance) => unknown; rest: string; down: string }>[] = [
  { name: 'timed block time', element: grid, control: (props) => props.testID === 'time-grid-event', painted: (host) => textIn(host, '09:00'), rest: tokens.fg3, down: tokens.fg2 },
  { name: 'week day header fill', element: grid, control: (props) => props.testID === 'time-grid-col-header', painted: (host) => fillIn(host, 'testID', 'time-grid-col-header-fill'), rest: 'transparent', down: tokens.bgHover },
  { name: 'checklist reset glyph', element: <HabitChecklist items={[{ text: 'Read', isChecked: true }]} interactive onReset={vi.fn()} />,
    control: (props) => props.accessibilityLabel === 'habits.form.resetChecklist', painted: shownIconColor, rest: tokens.primary, down: tokens.fg2 },
  { name: 'emoji well', element: <HabitEmojiSelector selectedEmoji="" tokens={tokens} styles={createStyles(tokens)} onSelect={vi.fn()} />,
    control: (props) => props.accessibilityLabel === 'habits.form.emojiOpenPicker', painted: (host) => fillIn(host, 'testID', 'habit-emoji-well'), rest: tokens.bgWell, down: tokens.bgHover },
  { name: 'reminder day option', element: <ScheduledReminderSection tokens={tokens} reminderEnabled scheduledReminders={[]} onSetScheduledReminders={vi.fn()} onValidationError={vi.fn()} />,
    control: (props) => props.accessibilityLabel === 'habits.form.scheduledReminderDayBefore', painted: (host) => textIn(host, 'habits.form.scheduledReminderDayBefore'), rest: tokens.fg3, down: tokens.fg2 },
  { name: 'answer block habit check', element: <AnswerBlock definition={{ kind: 'pickList', block: pickListBlockFixture }} />,
    control: (props) => props.accessibilityRole === 'checkbox' && props['data-slot'] === 'check-row-control',
    painted: (host) => styleOf(hostsOf(host, 'View').find((node) => node.props['data-slot'] === 'press-down')!).opacity, rest: '0', down: '1' },
]

describe('each other function child', () => {
  it.each(controls)('paints the $name on press with no render', async ({ element, control, painted, rest, down }) => {
    const { tree, commits } = await profiled(element)
    const host = () => hostsOf(tree.root, 'Pressable').find((node) => control(node.props))!
    expect(String(painted(host()))).toBe(rest)
    expect(await pressCommits(host(), commits, () => { expect(String(painted(host()))).toBe(down) })).toBe(0)
    expect(String(painted(host()))).toBe(rest)
    await act(() => tree.update(<></>))
  })
})
