import React from 'react'
import { describe, expect, it } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-share-dialog'
import { PromptContentHeightContext, SheetContentBudgetContext } from '@/components/ui/sheet-content-budget'

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Layout = (event: unknown) => void
type Host = { type: unknown; props: Record<string, unknown> }
interface Tree { root: { findAll: (predicate: (node: Host) => boolean) => Host[] }; update: (element: React.ReactElement) => void }

function preview(budget: number | null, content: number | null) {
  return (
    <SheetContentBudgetContext value={budget}><PromptContentHeightContext value={content}><MilestoneCardPreview>{null}</MilestoneCardPreview></PromptContentHeightContext></SheetContentBudgetContext>
  )
}

async function settle({ budget, rest, width, card, passes = 6 }: Readonly<{ budget: number | null; rest: number | null; width: number; card: number; passes?: number }>) {
  let tree!: Tree
  await TestRenderer.act(() => { tree = TestRenderer.create(preview(budget, rest === null ? null : rest + card)) })
  const host = (testID: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!
  await TestRenderer.act(() => { (host('milestone-card-scale').props.onLayout as Layout)({ nativeEvent: { layout: { width: 360, height: card } } }) })
  let frame = card
  const scales: number[] = []
  for (let pass = 0; pass < passes; pass += 1) {
    await TestRenderer.act(() => {
      tree.update(preview(budget, rest === null ? null : rest + frame))
      ;(host('milestone-card-preview').props.onLayout as Layout)({ nativeEvent: { layout: { width, height: frame } } })
    })
    scales.push((host('milestone-card-scale').props.style as { transform: { scale: number }[] }).transform[0]!.scale)
    frame = (host('milestone-card-preview').props.style as { height?: number }[]).flat().find((style) => style.height != null)?.height ?? frame
  }
  return scales
}

describe('MilestoneCardPreview fit (mobile)', () => {
  it('scales to the column width when the sheet has room', async () => {
    expect((await settle({ budget: 600, rest: 100, width: 270, card: 300 })).at(-1)).toBe(0.75)
  })

  it('scales to the height that the sheet leaves, below the width scale, and stays there', async () => {
    const scales = await settle({ budget: 300, rest: 200, width: 360, card: 300 })
    expect(scales.at(-1)).toBeCloseTo(100 / 300)
    expect(new Set(scales.slice(-3)).size).toBe(1)
  })

  it('keeps the width scale outside a sheet', async () => {
    expect((await settle({ budget: null, rest: null, width: 360, card: 300 })).at(-1)).toBe(1)
  })

  it('settles at 0 when the rest of the sheet fills the budget, with no flicker', async () => {
    const scales = await settle({ budget: 250, rest: 300, width: 360, card: 300 })
    expect(scales.slice(-4)).toEqual([0, 0, 0, 0])
  })
})
