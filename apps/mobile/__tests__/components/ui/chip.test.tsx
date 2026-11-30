import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Chip } from '@/components/ui/chip'

const TestRenderer = require('react-test-renderer')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

function renderChip(element: React.ReactElement) {
  let tree!: { root: TestNode }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  const control = tree.root.findAll((node) => node.type === 'Pressable')[0]!
  const label = tree.root.findAll((node) => node.type === 'Text')[0]!
  return { control, label }
}

describe('Chip (mobile)', () => {
  it('marks a disabled chip as a disabled button', () => {
    const { control } = renderChip(<Chip disabled onPress={vi.fn()} accessibilityLabel="When, Today, Locked">Today</Chip>)
    expect(control.props.disabled).toBe(true)
    expect(control.props.accessibilityRole).toBe('button')
    expect(control.props.accessibilityState).toMatchObject({ disabled: true })
  })

  it('renders a chip with no press as read-only text, not as a button', () => {
    const { control } = renderChip(<Chip accessibilityLabel="Track, Weekly">Weekly</Chip>)
    expect(control.props.accessibilityRole).toBe('text')
    expect(control.props.onPress).toBeUndefined()
    expect(control.props.accessibilityState).toEqual({ selected: false })
  })

  it('keeps a whole chip label free of the one line ellipsis', () => {
    expect(renderChip(<Chip onPress={vi.fn()}>One time task</Chip>).label.props.numberOfLines).toBe(1)
    expect(renderChip(<Chip whole onPress={vi.fn()}>One time task</Chip>).label.props.numberOfLines).toBeUndefined()
  })
})
