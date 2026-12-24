import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, create } from 'react-test-renderer'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import type { TFunction } from 'i18next'
import type { CalendarSyncEvent } from '@orbit/shared'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'
import { createTokensV2 } from '@/lib/theme'
import { PersonalText } from '@/components/ui/personal-text'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'

const theme = vi.hoisted((): { currentScheme: 'orange'; currentTheme: 'dark' | 'light' } => ({
  currentScheme: 'orange', currentTheme: 'dark',
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => theme }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))

const event: CalendarSyncEvent = {
  id: 'event', title: 'Weekly planning', calendarName: 'Work calendar',
  description: 'Review every preparation step before importing.',
  startDate: '2026-07-01', startTime: '09:00', endTime: '10:00',
  isRecurring: true, recurrenceRule: 'RRULE:FREQ=DAILY', reminders: [10],
}
const blockedEvent: CalendarSyncEvent = { ...event, recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z', startDate: '2026-01-01', startTime: '00:30', startUtc: '2026-01-01T05:30:00Z', recurrenceTimeZone: null }

interface RowNode {
  type: unknown
  parent: RowNode | null
  props: Record<string, any>
}

interface RowTree {
  root: { findAll: (predicate: (node: RowNode) => boolean) => RowNode[] }
  unmount: () => void
}

const trees: RowTree[] = []
afterEach(() => { void act(() => { trees.splice(0).forEach((tree) => tree.unmount()) }) })

function renderRow(overrides: Partial<React.ComponentProps<typeof CalendarSyncEventRow>> = {}) {
  let tree!: RowTree
  void act(() => {
    tree = create(<CalendarSyncEventRow event={event} weekStartDay={1} selected={false} isReviewMode={false} suggestionId={null} dismissPending={false}
      t={((key: string) => key) as TFunction} onToggle={vi.fn()} onDismiss={vi.fn()} {...overrides} />)
    trees.push(tree)
  })
  return tree
}

const checkbox = (tree: RowTree) => tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'checkbox')[0]!
const buttons = (tree: RowTree) => tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button')
const point = (tree: RowTree) => tree.root.findAll((node) => node.type === 'View' && StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).width === 24 && StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).height === 24)[0]!

describe('calendar import row', () => {
  it.each((['dark', 'light'] as const).flatMap((mode) => ['plain', 'selected', 'blocked'].map((state) => ({ mode, state }))))('draws the $state row on the paper in $mode with its own point and no separator', ({ mode, state }) => {
    theme.currentTheme = mode
    const paper = createTokensV2('orange', mode)
    const blocked = state === 'blocked'
    const tree = renderRow({ event: blocked ? blockedEvent : event, selected: state === 'selected' })
    const row = checkbox(tree)
    expect(row.props.disabled).toBe(blocked)
    expect(row.props.accessibilityState).toEqual({ checked: state === 'selected', disabled: blocked })
    if (blocked) expect(row.props.accessibilityHint).toBe('calendar.importIssue.utcUntilOffsetShift')
    const flattened = StyleSheet.flatten(row.props.style as StyleProp<ViewStyle>)
    expect(flattened).not.toHaveProperty('borderBottomWidth')
    expect(flattened).not.toHaveProperty('backgroundColor')
    const drawn = StyleSheet.flatten(point(tree).props.style as StyleProp<ViewStyle>)
    expect(drawn.backgroundColor).toBe(state === 'selected' ? paper.primary : 'transparent')
    expect(drawn.opacity).toBe(blocked ? 0.5 : 1)
  })

  it('expands the existing event title without duplicating it or exposing the description', () => {
    const tree = renderRow({ selected: true })
    const disclosure = buttons(tree).find((node) => node.props.accessibilityLabel === 'contextMenu.viewDetails')!
    const titles = () => tree.root.findAll((node) => node.type === PersonalText && node.props.children === event.title)
    expect(titles()).toHaveLength(1)
    expect(titles()[0]!.props.expanded).toBe(false)
    void act(() => { disclosure.props.onPress() })
    expect(disclosure.props.accessibilityState).toMatchObject({ expanded: true })
    expect(titles()).toHaveLength(1)
    expect(titles()[0]!.props.expanded).toBe(true)
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === event.description)).toHaveLength(0)
    void act(() => { disclosure.props.onPress() })
    expect(titles()[0]!.props.expanded).toBe(false)
  })

  it('gives each target at least 48 by 48 and the row 50', () => {
    const tree = renderRow({ isReviewMode: true, suggestionId: 'suggestion' })
    for (const control of buttons(tree)) expect(StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>)).toMatchObject({ minHeight: 48, minWidth: 48 })
    const heights: number[] = []
    for (let ancestor: RowNode | null = checkbox(tree).parent; ancestor; ancestor = ancestor.parent) {
      if (typeof ancestor.type === 'string') heights.push(Number(StyleSheet.flatten(ancestor.props.style as StyleProp<ViewStyle>).minHeight))
    }
    expect(Math.max(...heights)).toBeGreaterThanOrEqual(50)
  })

  it.each((['dark', 'light'] as const).flatMap((mode) => [false, true].flatMap((selected) => [false, true].map((blocked) => ({ mode, selected, blocked })))))('keeps native text readable on the paper in $mode, selected: $selected, blocked: $blocked, and reports each action', ({ mode, selected, blocked }) => {
    theme.currentTheme = mode
    const paper = createTokensV2('orange', mode)
    const onToggle = vi.fn()
    const onDismiss = vi.fn()
    const tree = renderRow({ event: blocked ? blockedEvent : event, selected, isReviewMode: true, suggestionId: 'suggestion', onToggle, onDismiss })
    const texts = tree.root.findAll((node) => node.type === 'Text' && node.props.importantForAccessibility !== 'no-hide-descendants')
    expect(texts.length).toBeGreaterThanOrEqual(2)
    for (const text of texts) {
      const color = String(StyleSheet.flatten(text.props.style as StyleProp<TextStyle>).color)
      expect(contrastOnSurface(color, [paper.bg]), String(text.props.children)).toBeGreaterThanOrEqual(4.5)
    }
    const row = checkbox(tree)
    expect(row.props.accessibilityState).toEqual({ checked: selected, disabled: blocked })
    if (!blocked) {
      void act(() => { row.props.onPress() })
      expect(onToggle).toHaveBeenCalledWith(event.id)
    }
    void act(() => { buttons(tree).find((node) => node.props.accessibilityLabel === 'calendar.autoSync.dismissSuggestion')!.props.onPress() })
    expect(onDismiss).toHaveBeenCalledWith('suggestion')
    expect(onToggle).toHaveBeenCalledTimes(blocked ? 0 : 1)
  })
})
