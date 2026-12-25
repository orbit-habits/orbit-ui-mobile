import { describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { buildSearchMatchLines } from '@orbit/shared/utils'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { SearchResult } from '@/components/search/search-results'
import { renderedText } from '@/__tests__/support/react-test-renderer'

describe('typed search match', () => {
  it('names the parent of a sub-habit', async () => {
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<SearchResult habit={createMockHabit({ title: 'Vitamin D' })} parentTitle="Post Lunch" query="vitamin" onOpen={vi.fn()} />) })
    const row = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button')[0]!
    expect(row.props.accessibilityLabel).toMatch(/Vitamin D.*(Part of Post Lunch|habits\.search\.partOf)/)
    await act(() => tree.update(<></>))
  })

  it.each(['UnbrokenToken'.repeat(24), 'Read extraordinarilyLongWord daily before breakfast with the people in my neighborhood'])('retains the full match for %s', async (name) => {
    const habit = createMockHabit({ searchMatches: [{ field: 'tag', value: name }] })
    const match = buildSearchMatchLines('Read', habit, (key) => key)[0]!
    let tree!: ReactTestRenderer
    await act(() => { tree = create(<SearchResult habit={habit} query="Read" onOpen={vi.fn()} />) })
    const line = tree.root.findAll((node) => String(node.type) === 'Text' && renderedText(node.props.children).includes(match.fragment!))
    expect(line.length, 'the match shows whole').toBeGreaterThan(0)
    for (const text of line) {
      expect(text.props.numberOfLines, 'no line limit cuts the match').toBeUndefined()
      expect(text.props.ellipsizeMode).toBeUndefined()
    }
    const row = tree.root.findAll((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button')[0]!
    expect(row.props.accessibilityLabel).toContain(match.text)
    await act(() => tree.update(<></>))
  })
})
