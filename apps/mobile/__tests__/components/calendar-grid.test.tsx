import React, { type ComponentProps } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCalendarMonthModel, buildCalendarRangeModel, type CalendarMonthDay } from '@orbit/shared/utils'
import { CalendarGrid as CalendarGridComponent } from '@/app/(tabs)/calendar/_components/calendar-grid'
import { CalendarRangeView } from '@/app/(tabs)/calendar/_components/calendar-range-view'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'
import { PointerType, State, type PanGesture } from 'react-native-gesture-handler'
import { useHorizontalSwipe } from '@/hooks/use-horizontal-swipe'

const todaySource = vi.hoisted(() => ({ value: '2026-09-11' }))

vi.mock('@/app/(tabs)/use-today-date', () => ({
  useCurrentDate: () => todaySource.value,
}))

interface TestNode {
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
  type: unknown
  props: Record<string, unknown> & { children?: unknown; style?: StyleProp<ViewStyle> }
}

interface TestTree {
  toJSON(): Parameters<typeof measureProfileRow>[0]
  update(element: React.ReactNode): void
  unmount(): void
  root: {
    findByProps(props: Record<string, unknown>): TestNode
    findAll(predicate: (node: TestNode) => boolean): TestNode[]
  }
}

interface TestRendererApi {
  create(element: React.ReactNode): TestTree
  act(callback: () => void): void
}

const TestRenderer: TestRendererApi = require('react-test-renderer')

function CalendarGrid(props: Omit<ComponentProps<typeof CalendarGridComponent>, 'todayKey'>) {
  return <CalendarGridComponent {...props} todayKey={useCurrentDate()} />
}

function gridDay(dateStr: string, completedCount = 0, totalCount = 1): CalendarMonthDay {
  const date = new Date(`${dateStr}T12:00:00`)
  return {
    date,
    dateStr,
    day: date.getDate(),
    isCurrentMonth: true,
    isToday: dateStr === '2026-09-11',
    entries: [],
    completedCount,
    totalCount,
    completionRatio: totalCount > 0 ? completedCount / totalCount : 0,
  }
}

function SwipeCalendarGrid({ onSwipeLeft, onSwipeRight }: Readonly<{
  onSwipeLeft: () => void
  onSwipeRight: () => void
}>) {
  const swipeGesture = useHorizontalSwipe({ onSwipeLeft, onSwipeRight })
  return <CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={[gridDay('2026-09-11')]} weekdayHeaders={[]} selectedDay={null}
    onSelectDay={vi.fn()} swipeGesture={swipeGesture} />
}

function dispatchSwipe(gesture: PanGesture, translationX: number, translationY = 0, velocityX = 300, startX = 100) {
  gesture.detectorCallbacks.jsEventHandler!({
    handlerTag: gesture.handlerTag,
    state: State.END,
    oldState: State.ACTIVE,
    handlerData: {
      numberOfPointers: 1, pointerType: PointerType.TOUCH,
      x: 0, y: 0, absoluteX: startX + translationX, absoluteY: 0,
      translationX, translationY, velocityX, velocityY: 0, changeX: 0, changeY: 0,
      stylusData: { tiltX: 0, tiltY: 0, azimuthAngle: 0, altitudeAngle: 0, pressure: 0 },
    },
  })
}

const weekdays = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, index) => ({ key: String(index), label }))
describe('CalendarGrid (mobile)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-11T12:00:00'))
    todaySource.value = '2026-09-11'
  })

  afterEach(() => vi.useRealTimers())

  it('pages in both directions with the installed pan hook', () => {
    const onSwipeLeft = vi.fn()
    const onSwipeRight = vi.fn()
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<SwipeCalendarGrid onSwipeLeft={onSwipeLeft} onSwipeRight={onSwipeRight} />) })
    const gesture = tree.root.findAll((node) => node.type === 'GestureDetector')[0]!.props.gesture as PanGesture
    expect(gesture.type).toBe('PanGestureHandler')
    expect(gesture.config).toMatchObject({ activeOffsetXStart: -50, activeOffsetXEnd: 50, failOffsetYStart: -50, failOffsetYEnd: 50 })
    TestRenderer.act(() => {
      dispatchSwipe(gesture, -50)
      dispatchSwipe(gesture, -60, 60)
      dispatchSwipe(gesture, -60, 0, 199)
      dispatchSwipe(gesture, -60, 0, 300, 24)
      dispatchSwipe(gesture, -60, 0, 300, 388)
    })
    expect(onSwipeLeft).not.toHaveBeenCalled()
    expect(onSwipeRight).not.toHaveBeenCalled()
    TestRenderer.act(() => { dispatchSwipe(gesture, -60); dispatchSwipe(gesture, 60) })
    expect(onSwipeLeft).toHaveBeenCalledOnce()
    expect(onSwipeRight).toHaveBeenCalledOnce()
  })

  it.each([360, 363.5, 412, 600, 840, 1352].map((width) => ({ width })))('gives each point of the month a target of 44 or more in seven columns at $width', ({ width }) => {
    const month = buildCalendarMonthModel(new Date(2026, 8, 1), new Map(), 1, '2026-09-11')
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={month.gridDays} weekdayHeaders={weekdays} selectedDay={null} onSelectDay={vi.fn()} />) })
    try {
      const measured = measureProfileRow(tree.toJSON(), width - 52, 1)
      const points = measured.controls.filter((control) => control.accessibilityLabel?.includes('2026'))
      expect(points).toHaveLength(30)
      for (const point of points) {
        expect(point.width, point.accessibilityLabel).toBeGreaterThanOrEqual(44)
        expect(point.height, point.accessibilityLabel).toBeGreaterThanOrEqual(44)
      }
      expect(new Set(points.map((point) => Math.round(point.top))).size).toBe(5)
      expect(new Set(points.map((point) => Math.round(point.left))).size).toBe(7)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it('does not reserve a sixth row for a five-week month', () => {
    const { gridDays } = buildCalendarMonthModel(new Date(2026, 8, 1), new Map(), 1, '2026-09-11')
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={gridDays} weekdayHeaders={weekdays} selectedDay={null} onSelectDay={vi.fn()} />) })
    expect(measureProfileRow(tree.toJSON(), 360 - 52, 1).controls.filter((control) => control.accessibilityLabel?.includes('2026'))).toHaveLength(30)
    expect(gridDays.length).toBeLessThanOrEqual(35)
    TestRenderer.act(() => tree.unmount())
  })

  it('names each point with its date, its state and whether it is today, and marks the selected one', () => {
    const tree = (() => {
      let created!: TestTree
      TestRenderer.act(() => { created = TestRenderer.create(<CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={[gridDay('2026-09-10'), gridDay('2026-09-11'), gridDay('2026-09-12')]} weekdayHeaders={weekdays} selectedDay="2026-09-10" onSelectDay={vi.fn()} />) })
      return created
    })()
    const buttons = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
    expect(buttons).toHaveLength(3)
    const [yesterday, today, tomorrow] = buttons.map((button) => String(button.props.accessibilityLabel))
    expect(yesterday).toContain('Thu Sep 10 2026')
    expect(today).toContain('calendar.dayCell.today')
    expect(tomorrow).toContain('calendar.dayCell.future')
    expect(buttons[0]!.props.accessibilityState).toMatchObject({ selected: true })
    expect(buttons[1]!.props.accessibilityState).toMatchObject({ selected: false })
    TestRenderer.act(() => tree.unmount())
  })

  it('keeps read-only dates selectable and tells a screen reader that they are read only', () => {
    const onSelectDay = vi.fn()
    const days = [gridDay('2026-09-03'), gridDay('2026-09-10'), gridDay('2026-09-12')]
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={days} weekdayHeaders={weekdays} selectedDay={null} onSelectDay={onSelectDay} />) })
    const buttons = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
    expect(buttons).toHaveLength(days.length)
    expect(String(buttons[0]!.props.accessibilityLabel)).toContain('calendar.dayCell.readOnly')
    expect(String(buttons[1]!.props.accessibilityLabel)).not.toContain('calendar.dayCell.readOnly')
    TestRenderer.act(() => { (buttons[0]!.props.onPress as () => void)(); (buttons[2]!.props.onPress as () => void)() })
    expect(onSelectDay).toHaveBeenNthCalledWith(1, '2026-09-03')
    expect(onSelectDay).toHaveBeenNthCalledWith(2, '2026-09-12')
    TestRenderer.act(() => tree.unmount())
  })

  it('moves the write window when the app today source advances', () => {
    const days = [gridDay('2026-09-04'), gridDay('2026-09-11'), gridDay('2026-09-12')]
    const view = <CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={days} weekdayHeaders={weekdays} selectedDay={null} onSelectDay={vi.fn()} />
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(view) })
    const label = (date: string) => String(tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'button' && String(node.props.accessibilityLabel).includes(new Date(`${date}T12:00:00`).toDateString()))[0]!.props.accessibilityLabel)
    expect(label('2026-09-11')).toContain('calendar.dayCell.today')
    expect(label('2026-09-12')).toContain('calendar.dayCell.future')
    todaySource.value = '2026-09-12'
    TestRenderer.act(() => { tree.update(<CalendarGrid dayLabel={(date) => date.toDateString()} gridDays={days} weekdayHeaders={weekdays} selectedDay={null} onSelectDay={vi.fn()} />) })
    expect(label('2026-09-11')).not.toContain('calendar.dayCell.today')
    expect(label('2026-09-12')).toContain('calendar.dayCell.today')
    TestRenderer.act(() => tree.unmount())
  })

  it.each([360, 412, 840].map((width) => ({ width })))('gives each of the fourteen days of the range a target of 44 or more in two lines of seven at $width', ({ width }) => {
    const range = buildCalendarRangeModel(new Date(2026, 8, 11), new Map(), 1, '2026-09-11')
    let tree!: TestTree
    TestRenderer.act(() => { tree = TestRenderer.create(<CalendarRangeView model={range} rangeLabel="Range" dayMap={new Map()} todayKey="2026-09-11" displayTime={(time) => time} language="en" onPick={vi.fn()} />) })
    try {
      const measured = measureProfileRow(tree.toJSON(), width - 52, 1)
      const days = measured.controls.filter((control) => /\d{4}|, /.test(control.accessibilityLabel ?? '') && control.width < width / 2)
      expect(days).toHaveLength(14)
      for (const day of days) {
        expect(day.width, day.accessibilityLabel).toBeGreaterThanOrEqual(44)
        expect(day.height, day.accessibilityLabel).toBeGreaterThanOrEqual(44)
      }
      expect(new Set(days.map((day) => Math.round(day.top))).size).toBe(2)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })
})
