import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OptionCard, OptionGroup } from '@/components/ui/option-card'
import { Proposed } from '@/components/ui/proposed'
import { measureDaySurface, type GeometryHost } from '@/__tests__/support/calendar-grid-geometry'
import { createTokensV2 } from '@/lib/theme'
import { __setWindowDimensions } from '@/test-mocks/react-native'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/components/ui/flow-look', () => ({ useFlowLook: () => ({ lookAtControl: vi.fn(), lookAway: vi.fn() }) }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => false }))
const TestRenderer = require('react-test-renderer')

const tokens = createTokensV2('orange', 'dark')
const choose = vi.fn()

function widths(element: ReactNode, width: number) {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const host = tree!.toJSON() as unknown as GeometryHost
  const cards = measureDaySurface(host, width).filter((record) => record.testID === 'option-card')
  const outlines = tree!.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === 'option-card-proposed-outline')
  TestRenderer.act(() => tree!.unmount())
  return { widths: cards.map((card) => card.width), heights: cards.map((card) => card.height), tops: cards.map((card) => card.top), outlines }
}

const whenOptions = (proposedIndex: number) => (
  <OptionGroup>
    {['Hoje', 'Amanhã', 'Todo dia', 'Sem data'].map((label, index) => (
      <OptionCard key={label} label={label} selected={index === proposedIndex} proposed={index === proposedIndex ? { label: 'Sugestão' } : undefined} onSelect={choose} />
    ))}
  </OptionGroup>
)

const setWindow = (width: number) => __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
beforeEach(() => setWindow(412))
afterEach(() => setWindow(412))

describe('the quick options below 1024 dp', () => {
  it.each([320, 343, 360, 375, 412])('stack in one full-width column at %i dp (card to group ratio 1.00)', (width) => {
    const group = width - 32
    const grid = widths(whenOptions(-1), group)
    expect(grid.widths).toHaveLength(4)
    for (const card of grid.widths) expect(card / group).toBeCloseTo(1, 5)
    for (let index = 1; index < grid.tops.length; index += 1) expect(grid.tops[index]! - grid.tops[index - 1]!).toBeCloseTo(grid.heights[index - 1]! + 12, 5)
  })
})

describe('the quick options at 1024 dp and above', () => {
  it('sit in a 2 column grid with 2 cards per row', () => {
    setWindow(1024)
    const group = 592
    const grid = widths(whenOptions(-1), group)
    expect(grid.widths).toHaveLength(4)
    for (const card of grid.widths) expect(card / group).toBeCloseTo(0.48, 5)
    expect(grid.tops[0]).toBe(grid.tops[1])
    expect(grid.tops[2]).toBe(grid.tops[3])
    expect(grid.tops[2]!).toBeGreaterThan(grid.tops[0]!)
  })
})

describe('a proposed quick option in the option grid', () => {
  it.each([320, 343, 412])('has the width and height of a plain option at %i dp (ratio 1.00)', (width) => {
    const grid = widths(whenOptions(2), width - 32)
    expect(grid.outlines).toHaveLength(1)
    expect(grid.widths).toHaveLength(4)
    expect(grid.widths[2]! / grid.widths[0]!).toBeCloseTo(1, 5)
    expect(new Set(grid.widths).size).toBe(1)
    expect(new Set(grid.heights).size).toBe(1)
    expect(grid.widths[0]).toBeCloseTo(width - 32, 1)
  })

  it('has the width of a plain option at 1024 dp (ratio 1.00)', () => {
    setWindow(1024)
    const grid = widths(whenOptions(2), 592)
    expect(grid.widths[2]! / grid.widths[0]!).toBeCloseTo(1, 5)
  })

  it('squeezes a card that sits inside a Proposed wrapper, which is why OptionCard owns the proposed state', () => {
    setWindow(1024)
    const wrapped = widths(
      <OptionGroup>
        <OptionCard label="Hoje" onSelect={choose} />
        <Proposed proposed scope="row" label="Sugestão"><OptionCard label="Todo dia" onSelect={choose} /></Proposed>
      </OptionGroup>,
      343,
    )
    expect(wrapped.widths[1]! / wrapped.widths[0]!).toBeLessThan(0.5)
  })

  it('draws the dashed hairline outline at the card radius inside the card, over the selection ring, with the label in fg-3', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<OptionCard label="Todo dia" selected proposed={{ label: 'Sugestão' }} onSelect={choose} />) })
    const host = (testID: string) => tree!.root.findAll((node: { type: unknown; props: { testID?: string } }) => typeof node.type === 'string' && node.props.testID === testID)[0]!
    expect(StyleSheet.flatten(host('option-card-proposed-outline').props.style)).toMatchObject({ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 1, borderStyle: 'dashed', borderColor: tokens.hairlineStrong, borderRadius: 20 })
    expect(StyleSheet.flatten(host('selection-ring').props.style)).toMatchObject({ borderWidth: 2, borderColor: tokens.primary })
    expect(StyleSheet.flatten(host('option-card-proposed-label').props.style)).toMatchObject({ position: 'absolute', width: 1, height: 1 })
    expect(host('option-card-proposed-label').props.accessibilityLabel).toBe('Sugestão')
    expect(host('option-card').props.accessibilityLabel).toBe('Todo dia')
    const text = tree!.root.findAll((node: { type: unknown; props: { children?: unknown } }) => node.type === 'Text' && node.props.children === 'Todo dia')[0]!
    expect(StyleSheet.flatten(text.props.style).color).toBe(tokens.fg3)
    TestRenderer.act(() => tree!.unmount())
  })

  it('draws no outline and keeps the label in fg-1 when it is not proposed', () => {
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<OptionCard label="Todo dia" onSelect={choose} />) })
    expect(tree!.root.findAll((node: { props: { testID?: string } }) => node.props.testID === 'option-card-proposed-outline')).toHaveLength(0)
    const text = tree!.root.findAll((node: { type: unknown; props: { children?: unknown } }) => node.type === 'Text' && node.props.children === 'Todo dia')[0]!
    expect(StyleSheet.flatten(text.props.style).color).toBe(tokens.fg1)
    TestRenderer.act(() => tree!.unmount())
  })
})
