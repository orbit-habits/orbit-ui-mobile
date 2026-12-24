import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { StyleSheet, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { SearchResult, Searching } from '@/components/search/search-results'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))

type MeasuredHost = Parameters<typeof measureProfileRow>[0]
const flat = (style: unknown) => StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style) as ViewStyle

describe('search rows (mobile)', () => {
  it('draws the result row as a plain line, with the title after the 24 point object slot and the 12 point gap', async () => {
    const habit = createMockHabit({ title: 'Read', emoji: null })
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<SearchResult habit={habit} query="Read" onOpen={vi.fn()} />) })
    const row = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.testID === 'search-result-row')[0]!
    expect(flat(row.props.style)).toMatchObject({ minHeight: 56 })
    expect(flat(row.props.style)).not.toHaveProperty('backgroundColor')
    expect(flat(row.props.style)).not.toHaveProperty('borderRadius')
    const measured = measureProfileRow((tree as unknown as { toJSON: () => MeasuredHost }).toJSON(), 412, 1)
    const frame = measured.boxes.find((box) => box.testID === 'search-result-row')!
    const title = measured.texts.find((text) => text.label === 'Read')!
    expect(frame.height).toBeGreaterThanOrEqual(44)
    expect(title.left, 'the title follows the 24 point slot and the 12 point gap').toBe(frame.left + 24 + 12)
    await act(() => tree.update(<></>))
  })

  it('draws the skeleton rows as plain lines of the height of a result row', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<Searching />) })
    const rows = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'search-skeleton-row')
    expect(rows).toHaveLength(3)
    for (const row of rows) expect(flat(row.props.style)).not.toHaveProperty('backgroundColor')
    const measured = measureProfileRow((tree as unknown as { toJSON: () => MeasuredHost }).toJSON(), 412, 1)
    const frame = measured.boxes.find((box) => box.testID === 'search-skeleton-row')!
    expect(frame.height, 'the skeleton row is as tall as a result row').toBe(56)
    await act(() => tree.update(<></>))
  })
})
