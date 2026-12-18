import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-share-dialog'
import { PromptContentHeightContext, SheetContentBudgetContext } from '@/components/ui/sheet-content-budget'

vi.mock('@/components/milestone-share/milestone-share-card', () => ({ MILESTONE_SHARE_CARD_WIDTH: 360 }))

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Layout = (event: unknown) => void

async function fit({ budget, content, width, frame, card }: Readonly<{ budget: number | null; content: number | null; width: number; frame: number; card: number }>) {
  let tree: { root: { findAll: (predicate: (node: { type: unknown; props: Record<string, unknown> }) => boolean) => { props: Record<string, unknown> }[] } } | undefined
  await TestRenderer.act(() => {
    tree = TestRenderer.create(
      <SheetContentBudgetContext value={budget}><PromptContentHeightContext value={content}><MilestoneCardPreview>{null}</MilestoneCardPreview></PromptContentHeightContext></SheetContentBudgetContext>,
    )
  })
  const host = (testID: string) => tree!.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!
  await TestRenderer.act(() => { (host('milestone-card-scale').props.onLayout as Layout)({ nativeEvent: { layout: { width: 360, height: card } } }) })
  await TestRenderer.act(() => { (host('milestone-card-preview').props.onLayout as Layout)({ nativeEvent: { layout: { width, height: frame } } }) })
  return (host('milestone-card-scale').props.style as { transform: { scale: number }[] }).transform[0]!.scale
}

describe('MilestoneCardPreview fit (mobile)', () => {
  it('scales to the column width when the sheet has room', async () => {
    expect(await fit({ budget: 600, content: 400, width: 270, frame: 233, card: 300 })).toBe(0.75)
  })

  it('scales to the height that the sheet leaves, below the width scale', async () => {
    // Budget 300, content 400 with a 200 frame: the rest is 200, so 100 is left for a 300 tall card.
    expect(await fit({ budget: 300, content: 400, width: 360, frame: 200, card: 300 })).toBeCloseTo(100 / 300)
  })

  it('keeps the width scale outside a sheet', async () => {
    expect(await fit({ budget: null, content: null, width: 360, frame: 300, card: 300 })).toBe(1)
  })

  it('never goes below zero when the rest of the sheet fills the budget', async () => {
    expect(await fit({ budget: 100, content: 400, width: 360, frame: 200, card: 300 })).toBe(0)
  })
})
