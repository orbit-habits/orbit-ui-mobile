import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { SIZES } from '@/components/kit/sizes'
import { describe, expect, it, vi } from 'vitest'
import type { DayCellWords } from '@orbit/shared/contracts/dates'
import { buildDayCellAccessibleName } from '@orbit/shared/utils'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'
import { DayCell } from '@/components/dates/day-cell'
import { CheckRow } from '@/components/ui/check-row'
import { PillButton } from '@/components/ui/pill-button'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { ListRow } from '@/components/ui/list-row'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { createTokensV2 } from '@/lib/theme'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/motion')>(),
  usePrefersReducedMotion: () => motion.reduced,
}))

vi.mock('@/hooks/use-time-format', () => ({
  useTimeFormat: () => ({ displayTime: (time: string) => time, uses24HourClock: true }),
}))

type StyledNode = Readonly<{
  props: {
    style?: StyleProp<ViewStyle & TextStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle & TextStyle>)
    accessibilityLabel?: string
    onPressIn?: () => void
    onPressOut?: () => void
    hitSlop?: unknown
    testID?: string
  }
  findAllByType(type: unknown): StyledNode[]
  findAllByProps(props: Record<string, unknown>): StyledNode[]
}>

type TestTree = Readonly<{ root: StyledNode; unmount(): void }>

const renderer = require('react-test-renderer') as {
  create(element: React.ReactElement): TestTree
  act(callback: () => void): void
}

const tokens = createTokensV2('purple', 'dark')

const cellWords: DayCellWords = {
  none: 'none',
  partial: 'partial',
  full: 'full',
  notScheduled: 'not scheduled',
  of: 'of',
  today: 'today',
  readOnly: 'read only',
}

const loggableFullDay = { day: 15, label: 'March 15', words: cellWords, done: 1, scheduled: 1, loggable: true, onPress: () => {} } as const
const readOnlyFullDay = { day: 15, label: 'March 15', words: cellWords, done: 1, scheduled: 1 } as const

function withTree<T>(element: React.ReactElement, read: (tree: TestTree) => T) {
  let created: TestTree | undefined
  renderer.act(() => { created = renderer.create(element) })
  if (!created) throw new Error('The renderer produced no tree')
  const tree = created
  const result = read(tree)
  renderer.act(() => tree.unmount())
  return result
}

function findPressable(tree: TestTree, label: string) {
  const control = tree.root.findAllByType(Pressable).find((node) => node.props.accessibilityLabel === label || (node.props.accessibilityLabel === undefined && node.findAllByProps({ children: label }).length > 0))
  if (!control) throw new Error(`Missing control: ${label}`)
  return control
}

function pressedFill(node: StyledNode, pressed: boolean) {
  renderer.act(() => { if (pressed) node.props.onPressIn?.(); else node.props.onPressOut?.() })
  return controlStyle(node, pressed)
}

function pressedStyle(element: React.ReactElement, label: string) {
  return withTree(element, (tree) => pressedFill(findPressable(tree, label), true))
}

function discFill(node: StyledNode) {
  return StyleSheet.flatten(node.findAllByProps({ testID: 'day-disc' })[0]!.props.style as StyleProp<ViewStyle>).backgroundColor
}

function numeralColor(node: StyledNode) {
  return StyleSheet.flatten(node.findAllByType(Text)[0]!.props.style as StyleProp<TextStyle>).color
}

describe('pressed hit area shapes', () => {
  it.each([false, true])('keeps the fill available with reduced motion: %s', (reduced) => {
    motion.reduced = reduced
    try {
      withTree(<MotionPressable accessibilityLabel="Retry" style={({ pressed }) => ({ backgroundColor: pressed ? tokens.bgHover : 'transparent' })}>Retry</MotionPressable>, (tree) => {
        renderer.act(() => findPressable(tree, 'Retry').props.onPressIn?.())
        const control = findPressable(tree, 'Retry')
        expect(controlStyle(control as never)).toMatchObject({
          backgroundColor: tokens.bgHover,
          transform: [{ scale: reduced ? 1 : 0.96 }],
        })
        renderer.act(() => control.props.onPressOut?.())
        expect(controlStyle(findPressable(tree, 'Retry') as never)).toMatchObject({ backgroundColor: 'transparent', transform: [{ scale: 1 }] })
      })
    } finally { motion.reduced = false }
  })

  it('keeps the small pill paint within its reserved 48px hit area', () => {
    withTree(<PillButton size="sm" accessibleName="Copy">Copy</PillButton>, (tree) => {
      const control = findPressable(tree, 'Copy')
      expect(control.props.hitSlop).toBe(2)
      expect(pressedFill(control, true)).toMatchObject({ minHeight: 44, minWidth: 44 })
    })
  })

  it('keeps the today ring out of the layout so its press fill reaches the outer edge', () => {
    const props = { ...loggableFullDay, today: true }
    withTree(<DayCell {...props} />, (tree) => {
      const control = findPressable(tree, buildDayCellAccessibleName(props, 'full'))
      expect(StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>).borderWidth ?? 0).toBe(0)
      renderer.act(() => control.props.onPressIn?.())
      const fill = control.findAllByProps({ testID: 'day-press-fill' })[0]!
      expect(StyleSheet.flatten(fill.props.style as StyleProp<ViewStyle>)).toMatchObject({ top: 0, bottom: 0, left: 0, right: 0 })
    })
  })

  it('scales the complete ListRow content and its independent round action, with no fill', () => {
    const row = <ListRow title="Account" accessibilityLabel="Account" onClick={() => {}} action={{ icon: 'download', label: 'More', onPress: () => {} }} />
    const scale = (tree: TestTree, slot: string) => (StyleSheet.flatten(tree.root.findAllByProps({ 'data-slot': slot })[0]!.props.style as StyleProp<ViewStyle>).transform as { scale: number }[])[0]!.scale
    withTree(row, (tree) => {
      const control = findPressable(tree, 'Account')
      expect(scale(tree, 'list-row-content')).toBe(1)
      pressedFill(control, true)
      expect(scale(tree, 'list-row-content')).toBeCloseTo(0.96)
      expect(tree.root.findAllByProps({ 'data-slot': 'list-row-fill' })).toHaveLength(0)
      pressedFill(control, false)
      expect(scale(tree, 'list-row-content')).toBe(1)
    })
    expect(pressedStyle(row, 'More')).toMatchObject({ borderRadius: 999 })
    withTree(row, (tree) => {
      pressedFill(findPressable(tree, 'More'), true)
      expect(scale(tree, 'press-scale')).toBeCloseTo(0.96)
      expect(tree.root.findAllByProps({ testID: 'list-row-action-feedback' })).toHaveLength(0)
    })
  })

  it('keeps compact and regular ListRow targets at their drawn floors', () => {
    expect(pressedStyle(<ListRow title="Habit" accessibilityLabel="Habit" onClick={() => {}} />, 'Habit').minHeight).toBe(SIZES.cell.height)
    expect(pressedStyle(<ListRow title="Goal habit" compact={false} accessibilityLabel="Goal habit" onClick={() => {}} />, 'Goal habit').minHeight).toBe(SIZES.cell.height)
    expect(pressedStyle(<ListRow title="Account" description="account@example.com" accessibilityLabel="Account" onClick={() => {}} />, 'Account').minHeight).toBe(SIZES.cell.height)
    expect(pressedStyle(<ListRow title="Account" description="account@example.com" accessibilityLabel="Account" compact onClick={() => {}} />, 'Account')).toMatchObject({ minHeight: SIZES.cell.height, paddingVertical: SIZES.cell.block })
    const row = <ListRow title="Key" accessibilityLabel="Key" compact onClick={() => {}} action={{ icon: 'trash', label: 'Revoke', onPress: () => {} }} />
    expect(pressedStyle(row, 'Key')).toMatchObject({ minHeight: SIZES.cell.height, paddingVertical: SIZES.cell.block })
    expect(pressedStyle(row, 'Revoke')).toMatchObject({ width: 48, height: 48, marginEnd: 8, alignSelf: 'center' })
    withTree(row, (tree) => {
      const body = pressedFill(findPressable(tree, 'Key'), false)
      const action = pressedFill(findPressable(tree, 'Revoke'), false)
      expect(Number(body.minHeight)).toBe(SIZES.cell.height)
      expect(Number(action.height)).toBe(48)
    })
  })

  it('scales the compact in-form ListRow content with no fill', () => {
    const row = <ListRow title="Templates" accessibilityLabel="Templates" compact onClick={() => {}} />
    withTree(row, (tree) => {
      pressedFill(findPressable(tree, 'Templates'), true)
      const content = tree.root.findAllByProps({ 'data-slot': 'list-row-content' })[0]!
      expect((StyleSheet.flatten(content.props.style as StyleProp<ViewStyle>).transform as { scale: number }[])[0]!.scale).toBeCloseTo(0.96)
      expect(tree.root.findAllByProps({ 'data-slot': 'list-row-fill' })).toHaveLength(0)
    })
  })

  it('fills the pressed check row at the row radius and clears it on release', () => {
    withTree(<CheckRow label="Water" checked={false} onChange={() => {}} />, (tree) => {
      const control = findPressable(tree, 'Water')
      expect(pressedFill(control, true)).toMatchObject({ borderRadius: 12, overflow: 'hidden', backgroundColor: tokens.bgHover })
      expect(pressedFill(control, false).backgroundColor).toBe('transparent')
    })
  })

  it('scales only an actionable settings group row, with no fill', () => {
    const rows = <><ListRow textMode="label" title="Theme" onClick={() => {}} /><ListRow readOnly textMode="label" title="Version" /></>

    withTree(rows, (tree) => {
      const action = findPressable(tree, 'Theme')
      const scale = () => (StyleSheet.flatten(tree.root.findAllByProps({ 'data-slot': 'list-row-content' })[0]!.props.style as StyleProp<ViewStyle>).transform as { scale: number }[])[0]!.scale
      pressedFill(action, true)
      expect(scale()).toBeCloseTo(0.96)
      expect(tree.root.findAllByProps({ 'data-slot': 'list-row-fill' })).toHaveLength(0)
      pressedFill(action, false)
      expect(scale()).toBe(1)
      expect(tree.root.findAllByType(Pressable).filter((node) => node.props.accessibilityLabel === 'Version')).toHaveLength(0)
    })
  })

  it('layers the day press fill over the whole round hit area without hiding the outcome', () => {
    const label = buildDayCellAccessibleName(loggableFullDay, 'full')

    withTree(<DayCell {...loggableFullDay} />, (tree) => {
      const control = findPressable(tree, label)
      expect(discFill(control)).toBe(tokens.fg1)
      expect(numeralColor(control)).toBe(tokens.bg)
      const fillColors = () => findPressable(tree, label).findAllByType(View).filter((node) => node.props.testID === 'day-press-fill').map((node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).backgroundColor)
      expect(fillColors()).toEqual(['transparent', 'transparent'])

      renderer.act(() => control.props.onPressIn?.())
      const pressed = findPressable(tree, label)
      expect(fillColors()).toEqual([tokens.bgHover, tokens.bgHover])
      const fill = pressed.findAllByProps({ testID: 'day-press-fill' })[0]
      expect(fill).toBeDefined()
      expect(StyleSheet.flatten(fill!.props.style as StyleProp<ViewStyle>)).toMatchObject({
        position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 17, backgroundColor: tokens.bgHover,
      })
      expect(discFill(pressed)).toBe(tokens.fg1)

      renderer.act(() => control.props.onPressOut?.())
      expect(fillColors()).toEqual(['transparent', 'transparent'])
    })
  })

  it('gives a read-only completed day no press fill', () => {
    withTree(<DayCell {...readOnlyFullDay} />, (tree) => {
      expect(tree.root.findAllByType(Pressable)).toHaveLength(0)
      expect(tree.root.findAllByProps({ testID: 'day-press-fill' })).toHaveLength(0)
      expect(discFill(tree.root)).toBe(tokens.fg1)
    })
  })

  const syncEvent = { id: 'e1', title: 'Weekly review', description: null, startDate: null, startTime: null, endTime: null, startUtc: null, recurrenceTimeZone: null, isRecurring: false, recurrenceRule: null, reminders: [] }
  const syncRow = (overrides: Partial<React.ComponentProps<typeof CalendarSyncEventRow>> = {}) => (
    <CalendarSyncEventRow event={syncEvent} weekStartDay={1} selected={false} isReviewMode={false} suggestionId={null} dismissPending={false}
      t={((key: string) => key) as never} onToggle={() => {}} onDismiss={() => {}} {...overrides} />
  )

  it('scales the calendar sync row body and its nested controls with the kit press, with no row fill', () => {
    withTree(syncRow({ isReviewMode: true, suggestionId: 'suggestion-1' }), (tree) => {
      const [body, dismiss, disclosure] = tree.root.findAllByType(Pressable)
      expect(tree.root.findAllByProps({ testID: 'calendar-event-fill' })).toHaveLength(0)
      for (const control of [body!, dismiss!, disclosure!]) {
        expect(pressedFill(control, true)).toMatchObject({ transform: [{ scale: 0.95 }] })
        expect(pressedFill(control, false)).toMatchObject({ transform: [{ scale: 1 }] })
      }
    })
  })

  it.each([false, true])('keeps the review dismiss target at 48 by 48 and disables it while pending: %s', (dismissPending) => {
    withTree(syncRow({ isReviewMode: true, suggestionId: 'suggestion-1', dismissPending }), (tree) => {
      const control = findPressable(tree, 'calendar.autoSync.dismissSuggestion')
      expect(control.props.hitSlop).toBeUndefined()
      expect(pressedFill(control, false)).toMatchObject({ minWidth: 48, minHeight: 48 })
      expect((control.props as { disabled?: boolean }).disabled).toBe(dismissPending)
    })
  })

  it('keeps a blocked calendar row disabled with its reason', () => {
    const blocked = { ...syncEvent, title: 'Midnight routine', isRecurring: true, recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z', startDate: '2026-01-01', startTime: '00:30', startUtc: '2026-01-01T05:30:00Z' }
    withTree(syncRow({ event: blocked }), (tree) => {
      const control = tree.root.findAllByType(Pressable)[0]!
      expect(control.props).toMatchObject({ accessibilityState: { disabled: true }, accessibilityHint: 'calendar.importIssue.utcUntilOffsetShift' })
    })
  })
})
