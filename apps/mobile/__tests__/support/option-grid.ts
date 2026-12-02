import { StyleSheet } from 'react-native'
import { expect } from 'vitest'

interface GridNode {
  type: unknown
  props: Record<string, unknown>
  parent: GridNode | null
  findAll(predicate: (node: GridNode) => boolean): GridNode[]
}

const isHost = (node: GridNode) => typeof node.type === 'string'
const styleOf = (node: GridNode) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown> | undefined

/** The container that holds every quick option of one question, and the width of the first card wrapper. */
export function readOptionGrid(root: object) {
  const cards = (root as unknown as GridNode).findAll((node) => isHost(node) && node.props.testID === 'option-card')
  expect(cards.length).toBeGreaterThan(1)
  let wrapper: GridNode | null = cards[0]!.parent
  while (wrapper && !(isHost(wrapper) && styleOf(wrapper)?.width !== undefined)) wrapper = wrapper.parent
  let grid: GridNode | null = cards[0]!.parent
  while (grid && !(isHost(grid) && grid.findAll((node) => isHost(node) && node.props.testID === 'option-card').length === cards.length && grid !== wrapper)) grid = grid.parent
  const style = styleOf(grid!) ?? {}
  return { direction: style.flexDirection ?? 'column', wraps: style.flexWrap === 'wrap', cardWidth: styleOf(wrapper!)?.width }
}

/** One full-width column below 1024: the grid stacks and each card fills the row. */
export function expectOptionColumn(root: Parameters<typeof readOptionGrid>[0]) {
  expect(readOptionGrid(root)).toEqual({ direction: 'column', wraps: false, cardWidth: '100%' })
}

/** The 2 column grid at 1024 and above: the grid wraps in a row and each card takes 48%. */
export function expectOptionTwoColumns(root: Parameters<typeof readOptionGrid>[0]) {
  expect(readOptionGrid(root)).toEqual({ direction: 'row', wraps: true, cardWidth: '48%' })
}
