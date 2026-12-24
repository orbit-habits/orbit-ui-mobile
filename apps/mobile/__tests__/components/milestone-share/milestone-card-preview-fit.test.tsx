import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-card-preview'
import { MILESTONE_SHARE_CARD_WIDTH } from '@/components/milestone-share/milestone-share-card'

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Host = { type: unknown; props: Record<string, unknown> }
interface Tree { root: { findAll: (predicate: (node: Host) => boolean) => Host[] }; unmount: () => void }

const host = (tree: Tree, testID: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!

async function mountAtColumnWidth(width: number) {
  let tree!: Tree
  await TestRenderer.act(() => { tree = TestRenderer.create(<MilestoneCardPreview><></></MilestoneCardPreview>) })
  await TestRenderer.act(() => {
    ;(host(tree, 'milestone-card-preview').props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width, height: 0 } } })
    ;(host(tree, 'milestone-card-scale').props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: MILESTONE_SHARE_CARD_WIDTH, height: 300 } } })
  })
  return tree
}

const scaleOf = (tree: Tree) => (host(tree, 'milestone-card-scale').props.style as { transform: { scale: number }[] }).transform[0]!.scale

describe('MilestoneCardPreview fit (phone)', () => {
  let tree: Tree | undefined
  afterEach(() => { tree?.unmount(); tree = undefined })

  it('keeps the full size of the card when its column is wide enough', async () => {
    tree = await mountAtColumnWidth(MILESTONE_SHARE_CARD_WIDTH + 100)
    expect(scaleOf(tree)).toBe(1)
  })

  it('shrinks only the preview when the column is narrower than the card', async () => {
    tree = await mountAtColumnWidth(MILESTONE_SHARE_CARD_WIDTH / 2)
    expect(scaleOf(tree)).toBe(0.5)
  })
})
