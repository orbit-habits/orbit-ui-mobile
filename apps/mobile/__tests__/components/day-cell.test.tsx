import React from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { DayCellWords } from '@orbit/shared/contracts/dates'
import { DayCell } from '@/components/dates/day-cell'
import { DayCircleSkeleton } from '@/components/dates/day-column-content'
import { MonthGrid } from '@/components/dates/month-grid'
import { getPrefersReducedMotion } from '@/lib/motion'
import { __setBoundingClientRect, __setWindowDimensions } from '../../test-mocks/react-native'

interface TestNode {
  type: unknown
  props: Record<string, unknown>
  children: TestNode[]
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}

interface TestTree { root: TestNode }

const TestRenderer: { create(element: React.ReactNode): TestTree; act(callback: () => void): void } = require('react-test-renderer')

const words: DayCellWords = { none: 'none', partial: 'partial', full: 'full', notScheduled: 'rest', of: 'of', today: 'today', readOnly: 'read only' }
const RINGS = 4

function setFontScale(fontScale: number) {
  __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale })
}

function hosts(tree: TestTree, predicate: (node: TestNode) => boolean) {
  return tree.root.findAll((node) => typeof node.type === 'string' && predicate(node))
}

function renderGrid(children: React.ReactNode, columnWidth?: number, selectionIndex?: number) {
  let tree!: TestTree
  TestRenderer.act(() => {
    tree = TestRenderer.create(<MonthGrid weekdayLabels={['M', 'T', 'W', 'T', 'F', 'S', 'S']} selectionIndex={selectionIndex}>{children}</MonthGrid>)
  })
  if (columnWidth !== undefined) measureColumn(tree, columnWidth)
  return tree
}

function measureColumn(tree: TestTree, columnWidth: number) {
  const row = hosts(tree, (node) => node.props.testID === 'month-grid-row-0')[0]!
  const slot = row.children[0]!
  TestRenderer.act(() => {
    (row.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: columnWidth * 7, height: columnWidth } } });
    (slot.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: columnWidth, height: columnWidth } } })
  })
}

function layoutPass(tree: TestTree, columnWidth: number, gap: number) {
  let y = 0
  const events = hosts(tree, (node) => String(node.props.testID).startsWith('month-grid-row-')).flatMap((row) => {
    const circles = row.findAll((node) => node.props.testID === 'day-circle' && typeof node.type === 'string')
    const height = Math.max(44, ...circles.map((circle) => Number(styleOf(circle).height)))
    const rowLayout = { x: 0, y, width: columnWidth * 7 + gap * 6, height }
    y += height + gap
    return [[row, rowLayout] as const, ...row.children.map((slot, column) =>
      [slot, { x: column * (columnWidth + gap), y: 0, width: columnWidth, height }] as const)]
  })
  TestRenderer.act(() => {
    for (const [node, layout] of events) (node.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout } })
  })
}

function styleOf(node: TestNode) {
  return StyleSheet.flatten(node.props.style as StyleProp<ViewStyle & TextStyle>)
}

function expectNumeralInsideCircle(tree: TestTree, fontScale: number) {
  const circle = Number(styleOf(hosts(tree, (node) => node.props.testID === 'day-circle')[0]!).width)
  const numeral = hosts(tree, (node) => node.type === 'Text' && node.props.maxFontSizeMultiplier !== undefined)[0]!
  const fontSize = Number(styleOf(numeral).fontSize) * Math.min(fontScale, Number(numeral.props.maxFontSizeMultiplier))
  expect(numeral.props.allowFontScaling).not.toBe(false)
  expect(2 * 0.6 * fontSize).toBeLessThanOrEqual(circle - RINGS)
  expect(1.3 * fontSize).toBeLessThanOrEqual(circle - RINGS + 0.001)
  return { circle, renderedScale: fontSize / Number(styleOf(numeral).fontSize) }
}

const variants = [
  ['read-only', {}],
  ['habit history', { habitHistory: true }],
  ['future', { future: true }],
] as const

describe('DayCell at large text', () => {
  beforeAll(() => getPrefersReducedMotion())
  afterEach(() => {
    setFontScale(1)
    __setBoundingClientRect({ x: 0, y: 0, width: 0, height: 0 })
  })

  it.each(variants)('keeps the %s numeral inside the circle at a font scale of 2', (_name, variant) => {
    setFontScale(2)
    for (const [columnWidth, size] of [[39, 39], [46, 46], [101, 68], [undefined, 44]] as const) {
      const tree = renderGrid(<DayCell day={28} words={words} {...variant} />, columnWidth)
      expect(expectNumeralInsideCircle(tree, 2).circle).toBe(size)
    }
  })

  it('limits the numeral only when the column has no more room', () => {
    for (const fontScale of [1, 2, 2.143]) {
      setFontScale(fontScale)
      const tree = renderGrid(<DayCell day={12} words={words} />, 101)
      expect(expectNumeralInsideCircle(tree, fontScale).renderedScale).toBeCloseTo(fontScale, 6)
    }
    setFontScale(3.571)
    expect(expectNumeralInsideCircle(renderGrid(<DayCell day={12} words={words} />, 46), 3.571).renderedScale).toBeLessThan(3.571)
  })

  it('keeps the resting circle at the default text size', () => {
    const tree = renderGrid(<DayCell day={30} words={words} />, 101)
    expect(expectNumeralInsideCircle(tree, 1).circle).toBe(34)
  })

  it('draws the first frame at the final size, so the moving ring does not travel on mount', () => {
    setFontScale(2)
    __setBoundingClientRect({ x: 0, y: 0, width: 101, height: 44 })
    const days = Array.from({ length: 35 }, (_, index) => <DayCell key={index} day={(index % 31) + 1} selected={index === 30} words={words} />)
    let tree!: TestTree
    TestRenderer.act(() => {
      tree = TestRenderer.create(<MonthGrid weekdayLabels={['M', 'T', 'W', 'T', 'F', 'S', 'S']} gap={4} selectionIndex={30}>{days}</MonthGrid>)
    })
    const firstFrame = hosts(tree, (node) => node.props.testID === 'day-circle').map((circle) => styleOf(circle).width)
    const ring = () => styleOf(hosts(tree, (node) => node.props.testID === 'selection-motion-indicator')[0]!)
    layoutPass(tree, 101, 4)
    const firstRing = ring()
    layoutPass(tree, 101, 4)
    expect(firstRing.transform).toEqual(ring().transform)
    expect(firstRing).toMatchObject({ width: 68, height: 68 })
    expect(new Set(firstFrame)).toEqual(new Set([68]))
  })

  it('gives the moving selection ring and the loading cell the size of the circle', () => {
    setFontScale(2)
    const selected = renderGrid(<DayCell day={12} selected words={words} />, 101, 0)
    const ring = hosts(selected, (node) => node.props.testID === 'selection-motion-indicator')[0]!
    expect(styleOf(ring)).toMatchObject({ width: 68, height: 68 })
    const loading = renderGrid(<DayCircleSkeleton />, 101)
    const shape = hosts(loading, (node) => node.props.testID === 'skeleton-grid-shape')[0]!
    expect(styleOf(shape)).toMatchObject({ width: 68, height: 68 })
  })
})
