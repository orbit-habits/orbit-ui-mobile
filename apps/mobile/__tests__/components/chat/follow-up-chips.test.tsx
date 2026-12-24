import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { FollowUpChips } from '@/components/chat/follow-up-chips'

const TestRenderer = require('react-test-renderer')
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key === 'nav.astra' ? 'Astra' : 'Next questions' }) }))
const ways = (tree: TestTree) => tree.root.findAll(node => typeof node.type === 'string' && node.props.accessibilityRole === 'button')
type TestNode = { type: unknown; props: Record<string, unknown>; findAll: (predicate: (node: TestNode) => boolean) => TestNode[] }
type TestTree = { root: TestNode; unmount: () => void; toJSON: () => unknown }
const trees: TestTree[] = []
function renderChips(followUps: string[], onSelect = vi.fn()) {
  let tree!: TestTree
  TestRenderer.act(() => { tree = TestRenderer.create(<FollowUpChips followUps={followUps} onSelect={onSelect} />) })
  trees.push(tree)
  return tree
}
afterEach(() => { TestRenderer.act(() => { trees.splice(0).forEach(tree => tree.unmount()) }) })

it('accepts a single follow-up and caps optional chips at two without a visible heading', () => {
  expect(renderChips([]).toJSON()).toBeNull()
  expect(ways(renderChips(['Review']))).toHaveLength(1)
  const tree = renderChips(['Review', 'Plan', 'Compare'])
  expect(ways(tree)).toHaveLength(2)
  expect(tree.root.findAll(node => node.type === 'Text' && node.props.children === 'Next questions')).toHaveLength(0)
})

it('uses the existing small pills and sends the full contextual question once', () => {
  const onSelect = vi.fn()
  const question = 'Compare Walk between 2026-10-01 and 2026-10-07 with the previous period.'
  let tree!: TestTree
  TestRenderer.act(() => { tree = TestRenderer.create(<FollowUpChips followUps={[question]} followUpContext={[
    { label: 'Compare', question, context: 'query_habits', target: 'habits', queryId: '11111111-1111-4111-8111-111111111111' },
  ]} onSelect={onSelect} />) })
  trees.push(tree)
  const chip = ways(tree)[0]!
  expect(chip.props).toMatchObject({ accessibilityLabel: 'Compare' })
  expect(chip.findAll(node => node.type === 'Text' && node.props.children === 'Compare')).toHaveLength(1)
  expect(chip.findAll(node => node.type === 'Svg' || node.props.testID === 'orbit-mascot')).toHaveLength(0)
  expect(chip.findAll(node => node.type === 'Text' && String(node.props.children).includes('Astra'))).toHaveLength(0)
  const select = chip.props.onPress as () => void
  TestRenderer.act(() => { select(); select() })
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(question)
})
