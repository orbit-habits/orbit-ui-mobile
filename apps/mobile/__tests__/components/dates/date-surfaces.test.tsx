import React from 'react'
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { describe, expect, it, vi } from 'vitest'
import type { DayCellWords } from '@orbit/shared/contracts/dates'
import { DayCell } from '@/components/dates/day-cell'
import { DayStrip } from '@/components/dates/day-strip'
import { EventRow } from '@/components/dates/event-row'
import { MonthGrid } from '@/components/dates/month-grid'
import { measureDaySurface, type GeometryHost } from '@/__tests__/support/calendar-grid-geometry'
import { createTokensV2 } from '@/lib/theme'

vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => false }))

interface TestNode {
  type: unknown
  props: Record<string, unknown>
  children: (TestNode | string)[]
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}

interface TestTree {
  root: {
    findByProps(props: Record<string, unknown>): TestNode
    findAllByProps(props: Record<string, unknown>): TestNode[]
    findAll(predicate: (node: TestNode) => boolean): TestNode[]
  }
  toJSON(): unknown
}

interface TestRendererApi {
  create(element: React.ReactNode): TestTree
  act(callback: () => void): void
}

const TestRenderer: TestRendererApi = require('react-test-renderer')
const cellWords: DayCellWords = {
  none: 'none',
  partial: 'partial',
  full: 'full',
  notScheduled: 'not scheduled',
  of: 'of',
  today: 'today',
  readOnly: 'read only',
}

function render(element: React.ReactNode): TestTree {
  let tree!: TestTree
  TestRenderer.act(() => {
    tree = TestRenderer.create(element)
  })
  return tree
}

describe('DayStrip', () => {
  it('renders habit entries in order with caller words and the strip label', () => {
    const tree = render(
      <DayStrip
        scope="habit"
        days={['done', 'missed', 'not-scheduled']}
        labels={['Mon 1', 'Tue 2', 'Wed 3']}
        words={{ done: 'complete', missed: 'missed', notScheduled: 'rest' }}
        label="Habit history"
      />,
    )
    const strip = tree.root.findByProps({ testID: 'day-strip-habit' })
    expect(strip.props.accessibilityLabel).toBe('Habit history')
    expect(tree.root.findByProps({ accessibilityLabel: 'Mon 1, complete' })).toBeTruthy()
    expect(tree.root.findByProps({ accessibilityLabel: 'Wed 3, rest' })).toBeTruthy()
    expect(tree.root.findByProps({ testID: 'day-strip-cell-done' })).toBeTruthy()
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: 'day-strip-cell-missed' }).props.style as StyleProp<ViewStyle>).borderColor).toBe(
      createTokensV2('purple', 'dark').statusEmpty,
    )
    expect(tree.root.findByProps({ testID: 'day-strip-cell-not-scheduled' })).toBeTruthy()
  })

  it('marks only the account today entry as current', () => {
    const tree = render(
      <DayStrip
        scope="account"
        days={['not-scheduled', 'active', 'frozen', 'missed', 'today']}
        words={{ notScheduled: 'nothing due', active: 'active', frozen: 'protected', missed: 'missed', today: 'today' }}
        label="Account streak"
      />,
    )
    const neutral = tree.root.findByProps({ testID: 'day-strip-cell-not-scheduled' })
    expect(neutral.props.accessibilityLabel).toBe('1, nothing due')
    expect(StyleSheet.flatten(neutral.props.style as StyleProp<ViewStyle>)).toMatchObject({ backgroundColor: createTokensV2('purple', 'dark').bgWell, borderWidth: 0 })
    const today = tree.root.findByProps({ testID: 'day-strip-cell-today' })
    expect(today.props.accessibilityState).toEqual({ selected: true })
    expect(tree.root.findByProps({ testID: 'day-strip-cell-active' }).props.accessibilityState).toEqual({ selected: false })
    const frozen = tree.root.findByProps({ testID: 'day-strip-cell-frozen' })
    const frozenStyle = StyleSheet.flatten(frozen.props.style as StyleProp<ViewStyle>)
    expect(frozenStyle.backgroundColor).toBe(createTokensV2('purple', 'dark').statusFrozen)
  })
})

describe('DayCell', () => {
  it.each([false, true].flatMap((selected) => ['press', 'hover'].map((phase) => ({ selected, phase }))))('replaces the well on $phase with selected=$selected', ({ selected, phase }) => {
    const tokens = createTokensV2('purple', 'dark')
    const tree = render(<DayCell day={12} loggable selected={selected} today words={cellWords} scheduled={4} done={1} onPress={() => {}} />)
    const cell = tree.root.findByProps({ testID: 'day-cell-partial' })
    const circleStyle = () => StyleSheet.flatten(tree.root.findByProps({ testID: 'day-circle' }).props.style as StyleProp<ViewStyle>)
    expect(circleStyle().backgroundColor).toBe(selected ? tokens.selectionBg : tokens.bgWell)
    const activate = cell.props[phase === 'press' ? 'onPressIn' : 'onHoverIn']
    const deactivate = cell.props[phase === 'press' ? 'onPressOut' : 'onHoverOut']
    expect(activate).toBeTypeOf('function')
    TestRenderer.act(() => { (activate as () => void)() })
    expect(circleStyle().backgroundColor).toBe(selected ? tokens.selectionBg : 'transparent')
    const fills = () => tree.root.findAll((node) => node.type === 'View' && node.props.testID === 'day-press-fill')
      .map((fill) => StyleSheet.flatten(fill.props.style as StyleProp<ViewStyle>).backgroundColor)
    expect(fills()).toEqual(selected ? [] : [tokens.bgHover])
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: 'day-today-ring' }).props.style as StyleProp<ViewStyle>)).toMatchObject({ borderColor: tokens.primary, borderWidth: 2 })
    TestRenderer.act(() => { (deactivate as () => void)() })
    expect(circleStyle().backgroundColor).toBe(selected ? tokens.selectionBg : tokens.bgWell)
    expect(fills()).toEqual(selected ? [] : ['transparent'])
  })

  it.each([
    { name: 'selected', selected: true, today: false },
    { name: 'today', selected: false, today: true },
    { name: 'selected today', selected: true, today: true },
  ])('draws a focus ring that differs from the $name ring without the moving selection', ({ selected, today }) => {
    const tokens = createTokensV2('purple', 'dark')
    const flat = (testID: string) => StyleSheet.flatten(tree.root.findByProps({ testID }).props.style as StyleProp<ViewStyle>)
    const tree = render(<DayCell day={12} loggable selected={selected} today={today} words={cellWords} scheduled={4} done={1} onPress={() => {}} />)
    const cell = tree.root.findByProps({ testID: 'day-cell-partial' })
    const restingRing = flat(today ? 'day-today-ring' : 'day-selection-ring')
    expect(restingRing).toMatchObject({ borderColor: tokens.primary, borderWidth: 2 })
    TestRenderer.act(() => { (cell.props.onFocus as () => void)() })
    expect(tree.root.findAllByProps({ testID: 'day-today-ring' })).toHaveLength(0)
    expect(tree.root.findAllByProps({ testID: 'day-selection-ring' })).toHaveLength(0)
    expect(flat('day-focus-ring')).toMatchObject({ borderColor: tokens.fg1, borderWidth: 2 })
    expect(flat('day-focus-ring').borderColor).not.toBe(restingRing.borderColor)
    expect(flat('day-focus-band')).toMatchObject({ borderRadius: 15, borderColor: tokens.bg, borderWidth: 2 })
    TestRenderer.act(() => { (cell.props.onBlur as () => void)() })
    expect(tree.root.findAllByProps({ testID: 'day-focus-ring' })).toHaveLength(0)
    expect(flat(today ? 'day-today-ring' : 'day-selection-ring')).toMatchObject({ borderColor: tokens.primary })
  })

  it('draws the focus ring and hides the moving selection ring while the selected day holds focus', () => {
    const tokens = createTokensV2('purple', 'dark')
    const grid = (
      <MonthGrid selectionIndex={0} weekdayLabels={['1', '2', '3', '4', '5', '6', '7']}>
        <DayCell day={1} loggable selected today words={cellWords} scheduled={4} done={1} onPress={() => {}} />
        <DayCell day={2} loggable words={cellWords} scheduled={4} done={1} onPress={() => {}} />
      </MonthGrid>
    )
    const tree = render(grid)
    const row = tree.root.findByProps({ testID: 'month-grid-row-0' })
    TestRenderer.act(() => (row.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 20, width: 320, height: 48 } } }))
    const slots = row.findAll((node) => String(node.type) === 'View' && !node.props.testID && Boolean(node.props.onLayout))
    for (const [index, slot] of slots.entries()) TestRenderer.act(() => (slot.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: index * 48, y: 0, width: 40, height: 48 } } }))
    TestRenderer.act(() => { (tree as unknown as { update(element: React.ReactNode): void }).update(grid) })
    const indicator = () => StyleSheet.flatten(tree.root.findByProps({ testID: 'selection-motion-indicator' }).props.style as StyleProp<ViewStyle>)
    expect(indicator()).toMatchObject({ borderColor: tokens.primary, borderWidth: 2 })
    expect(tree.root.findAllByProps({ testID: 'day-today-ring' })).toHaveLength(0)
    const selectedCell = tree.root.findAllByProps({ testID: 'day-cell-partial' })[0]!
    TestRenderer.act(() => { (selectedCell.props.onFocus as () => void)() })
    expect(indicator().borderColor).toBeUndefined()
    expect(StyleSheet.flatten(tree.root.findByProps({ testID: 'day-focus-ring' }).props.style as StyleProp<ViewStyle>)).toMatchObject({ borderColor: tokens.fg1, borderWidth: 2 })
    TestRenderer.act(() => { (selectedCell.props.onBlur as () => void)() })
    expect(indicator()).toMatchObject({ borderColor: tokens.primary, borderWidth: 2 })
    expect(tree.root.findAllByProps({ testID: 'day-focus-ring' })).toHaveLength(0)
  })

  it('shows the selection ring of a newly selected day before the first frame after the commit that moves the selection', async () => {
    const tokens = createTokensV2('purple', 'dark')
    const frames: (string | undefined)[] = []
    let watching = false
    let tree!: TestTree
    const indicator = () => StyleSheet.flatten(tree.root.findByProps({ testID: 'selection-motion-indicator' }).props.style as StyleProp<ViewStyle>)
    const watchFirstFrame = () => { if (watching) queueMicrotask(() => frames.push(indicator().borderColor as string | undefined)) }
    const grid = (selected: number) => (
      <React.Profiler id="month" onRender={watchFirstFrame}>
        <MonthGrid selectionIndex={selected} weekdayLabels={['1', '2', '3', '4', '5', '6', '7']}>
          <DayCell day={1} loggable selected={selected === 0} words={cellWords} scheduled={4} done={1} onPress={() => {}} />
          <DayCell day={2} loggable selected={selected === 1} words={cellWords} scheduled={4} done={1} onPress={() => {}} />
        </MonthGrid>
      </React.Profiler>
    )
    TestRenderer.act(() => { tree = TestRenderer.create(grid(0)) })
    const row = tree.root.findByProps({ testID: 'month-grid-row-0' })
    TestRenderer.act(() => (row.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 20, width: 320, height: 48 } } }))
    const slots = row.findAll((node) => String(node.type) === 'View' && !node.props.testID && Boolean(node.props.onLayout))
    for (const [index, slot] of slots.entries()) TestRenderer.act(() => (slot.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: index * 48, y: 0, width: 40, height: 48 } } }))
    TestRenderer.act(() => { (tree as unknown as { update(element: React.ReactNode): void }).update(grid(0)) })
    TestRenderer.act(() => { (tree.root.findAllByProps({ testID: 'day-cell-partial' })[0]!.props.onFocus as () => void)() })
    expect(indicator().borderColor).toBeUndefined()
    await Promise.resolve()
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const inAct = environment.IS_REACT_ACT_ENVIRONMENT
    environment.IS_REACT_ACT_ENVIRONMENT = false
    try {
      watching = true
      ;(tree as unknown as { update(element: React.ReactNode): void }).update(grid(1))
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      watching = false
      environment.IS_REACT_ACT_ENVIRONMENT = inAct
    }
    expect(frames[0]).toBe(tokens.primary)
    expect(indicator()).toMatchObject({ borderColor: tokens.primary, borderWidth: 2 })
    expect(tree.root.findAllByProps({ testID: 'day-selection-ring' })).toHaveLength(0)
    expect(tree.root.findAllByProps({ testID: 'day-focus-ring' }).length).toBeGreaterThan(0)
  })

  it('centres today and its status mark in a wide habit history slot', () => {
    const tree = render(<View style={{ width: 97 }}><DayCell day={11} today habitHistory scheduled={1} done={1} words={cellWords} /></View>)
    const boxes = measureDaySurface(tree.toJSON() as GeometryHost, 97)
    const ring = boxes.find((box) => box.testID === 'day-today-ring')!
    const disc = boxes.find((box) => box.testID === 'day-disc')!
    expect(ring.width).toBe(34)
    expect(ring.height).toBe(34)
    expect(disc.width).toBe(34)
    expect(disc.height).toBe(34)
    expect(ring.centerX).toBe(48.5)
    expect(disc.centerX).toBe(ring.centerX)
    expect(disc.centerY).toBe(ring.centerY)
  })

  it('renders a loggable button and presses once', () => {
    const onPress = vi.fn()
    const tree = render(<DayCell day={12} label="March 12" loggable words={cellWords} scheduled={4} done={1} onPress={onPress} />)
    const cell = tree.root.findByProps({ testID: 'day-cell-partial' })
    expect(cell.props.accessibilityRole).toBe('button')
    expect(cell.props.accessibilityLabel).toBe('March 12, partial 1 of 4')
    TestRenderer.act(() => {
      ;(cell.props.onPress as () => void)()
    })
    expect(onPress).toHaveBeenCalledTimes(1)
  })

  it('renders read-only, unscheduled, and outside outcomes from counts', () => {
    const unscheduled = render(<DayCell day={14} label="March 14" words={cellWords} done={0} scheduled={0} />)
    expect(unscheduled.root.findByProps({ testID: 'day-cell-not-scheduled' }).props.accessibilityLabel).toBe(
      'March 14, not scheduled, read only',
    )
    const unscheduledDisc = unscheduled.root.findByProps({ testID: 'day-disc' })
    expect(StyleSheet.flatten(unscheduledDisc.props.style as StyleProp<ViewStyle>).backgroundColor).toBe('transparent')

    const outside = render(<DayCell day={30} label="April 30" words={cellWords} outsideMonth />)
    const outsideCell = outside.root.findByProps({ testID: 'day-cell-none-outside-month' })
    expect(outsideCell.props.accessibilityElementsHidden).toBe(true)
    expect(outsideCell.props.onPress).toBeUndefined()
  })

  it('draws the partial arc from the exact completion fraction', () => {
    const circumference = Math.PI * 32
    const arcOffset = (tree: ReturnType<typeof render>) => {
      const arc = tree.root.findAll((node) => node.props.testID === 'day-arc' && Array.isArray(node.props.strokeDasharray))[0]!
      expect(arc.props.strokeDasharray).toEqual([circumference, circumference])
      const offset = arc.props.strokeDashoffset as number | { value: number }
      return typeof offset === 'number' ? offset : offset.value
    }
    const oneThird = render(<DayCell day={15} label="March 15" words={cellWords} scheduled={3} done={1} />)
    const oneThirdTrack = oneThird.root.findAll(
      (node) => node.type === 'Circle' && node.props.strokeDasharray === undefined,
    )[0]
    expect(oneThirdTrack?.props.stroke).toBe(createTokensV2('purple', 'dark').statusEmpty)
    expect(arcOffset(oneThird)).toBeCloseTo(circumference * (1 - 1 / 3))

    const twoThirds = render(<DayCell day={15} label="March 15" words={cellWords} scheduled={3} done={2} />)
    expect(arcOffset(twoThirds)).toBeCloseTo(circumference * (1 - 2 / 3))
  })

  it('uses the quiet habit-history treatment for completed, missed, and unscheduled days', () => {
    const tokens = createTokensV2('purple', 'dark')
    const completed = render(<DayCell day={15} label="March 15" words={cellWords} done={1} scheduled={1} habitHistory />)
    const completedText = completed.root.findAll((node) => node.type === 'Text' && node.props.children === 15)[0]
    expect(StyleSheet.flatten(completedText?.props.style as StyleProp<TextStyle>).color).toBe(tokens.bg)

    const missed = render(<DayCell day={16} label="March 16" words={cellWords} done={0} scheduled={1} habitHistory />)
    const missedDots = missed.root.findAll((node) => node.type === 'View' && StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>).width === 3)
    expect(missedDots).toHaveLength(1)
    expect(StyleSheet.flatten(missedDots[0]?.props.style as StyleProp<ViewStyle>).backgroundColor).toBe(tokens.statusEmpty)

    const unscheduled = render(<DayCell day={17} label="March 17" words={cellWords} done={0} scheduled={0} habitHistory />)
    const quietDisc = unscheduled.root
      .findAll((node) => node.type === 'View')
      .map((node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>))
      .find((style) => style.opacity !== undefined)
    expect(quietDisc?.opacity).toBeCloseTo(0.4)
  })
})

describe('MonthGrid', () => {
  it('takes its column count from labels and keeps child order', () => {
    const five = render(
      <MonthGrid weekdayLabels={['M', 'T', 'W', 'T', 'F']} label="Work week">
        <Text>one</Text><Text>two</Text>
      </MonthGrid>,
    )
    expect(five.root.findByProps({ testID: 'month-grid-5-columns' }).props.accessibilityLabel).toBe('Work week')
    const serialized = JSON.stringify(five.toJSON())
    expect(serialized.indexOf('one')).toBeLessThan(serialized.indexOf('two'))

    const seven = render(<MonthGrid weekdayLabels={['S', 'M', 'T', 'W', 'T', 'F', 'S']}><Text>day</Text></MonthGrid>)
    expect(seven.root.findByProps({ testID: 'month-grid-7-columns' })).toBeTruthy()
  })

  it('omits the header for an empty label list and keeps children', () => {
    const tree = render(<MonthGrid weekdayLabels={[]}><Text>day</Text></MonthGrid>)
    expect(tree.root.findAllByProps({ testID: 'month-grid-header' })).toHaveLength(0)
    expect(tree.root.findByProps({ testID: 'month-grid-days' }).children).toHaveLength(1)
    expect(tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'day')).toHaveLength(1)
  })

  it('uses the same gap on both axes and keeps seven slots in one row', () => {
    const tree = render(
      <MonthGrid weekdayLabels={['S', 'M', 'T', 'W', 'T', 'F', 'S']} gap={0}>
        {Array.from({ length: 7 }, (_, day) => <Text key={day}>{day + 1}</Text>)}
      </MonthGrid>,
    )
    const headerStyle = tree.root.findByProps({ testID: 'month-grid-header' }).props.style
    const daysStyle = tree.root.findByProps({ testID: 'month-grid-days' }).props.style
    const row = tree.root.findByProps({ testID: 'month-grid-row-0' })
    expect(headerStyle).toEqual(expect.arrayContaining([expect.objectContaining({ columnGap: 0 })]))
    expect(daysStyle).toEqual(expect.objectContaining({ rowGap: 0 }))
    expect(row.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ columnGap: 0 })]))
    const slots = row.findAll(
      (node) => node.type === 'View' && (node.props.style as { flex?: number }).flex === 1,
    )
    expect(slots).toHaveLength(7)
    expect(7 * 44).toBeLessThanOrEqual(320 - 8)
  })
})

describe('EventRow', () => {
  it('renders timed and all-day events without controls', () => {
    const timed = render(<EventRow time="09:00" title="Standup" source="Work" />)
    const timedRow = timed.root.findByProps({ testID: 'event-row-timed' })
    expect(timedRow.props.accessibilityLabel).toBe('09:00, Standup, Work')
    expect(timed.root.findAllByProps({ accessibilityRole: 'button' })).toHaveLength(0)

    const allDay = render(<EventRow allDayLabel="All day" title="Holiday" source="Personal" />)
    expect(allDay.root.findByProps({ testID: 'event-row-all-day' }).props.accessibilityLabel).toBe(
      'All day, Holiday, Personal',
    )
    expect(allDay.root.findAllByProps({ accessibilityRole: 'button' })).toHaveLength(0)
  })
})
