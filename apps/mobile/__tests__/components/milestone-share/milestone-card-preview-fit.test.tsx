import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-share-dialog'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { PromptContentHeightContext, SheetContentBudgetContext } from '@/components/ui/sheet-content-budget'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

vi.unmock('@/components/ui/sheet')
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }))
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))

const TestRenderer = require('react-test-renderer')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Host = { type: unknown; props: Record<string, unknown> }
interface Tree { root: { findAll: (predicate: (node: Host) => boolean) => Host[] }; update: (element: React.ReactElement) => void; unmount: () => void }

async function create(element: React.ReactElement) {
  let tree!: Tree
  await TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree
}

const host = (tree: Tree, testID: string) => tree.root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!

async function layout(node: Host, width: number, height: number) {
  await TestRenderer.act(() => { (node.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width, height } } }) })
}

const previewScale = (tree: Tree) => (host(tree, 'milestone-card-scale').props.style as { transform: { scale: number }[] }).transform[0]!.scale
const previewHeight = (tree: Tree) => (host(tree, 'milestone-card-preview').props.style as ({ height?: number } | null)[]).find((style) => style?.height != null)?.height

function preview(budget: number | null, content: number | null) {
  return (
    <SheetContentBudgetContext value={budget}><PromptContentHeightContext value={content}><MilestoneCardPreview>{null}</MilestoneCardPreview></PromptContentHeightContext></SheetContentBudgetContext>
  )
}

async function settle({ budget, rest, width, card }: Readonly<{ budget: number | null; rest: number | null; width: number; card: number }>) {
  const tree = await create(preview(budget, rest === null ? null : rest + card))
  await layout(host(tree, 'milestone-card-scale'), 360, card)
  let frame = card
  const scales: number[] = []
  for (let pass = 0; pass < 6; pass += 1) {
    await TestRenderer.act(() => { tree.update(preview(budget, rest === null ? null : rest + frame)) })
    await layout(host(tree, 'milestone-card-preview'), width, frame)
    scales.push(previewScale(tree))
    frame = previewHeight(tree) ?? frame
  }
  return scales
}

describe('MilestoneCardPreview fit (mobile)', () => {
  afterEach(() => { __resetTestHostConfig() })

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

  it('gives the card the body padding that the negative margins take back, with Orbit in the header', async () => {
    __setWindowDimensions({ width: 320, height: 568, scale: 2, fontScale: 1 })
    const tree = await create(
      <PromptSheet title="Title" primaryLabel="Share" onPrimary={vi.fn()} onClose={vi.fn()}>
        <MilestoneCardPreview>{null}</MilestoneCardPreview>
      </PromptSheet>,
    )
    const header = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Title' && node.props.onLayout !== undefined)[0]!
    await layout(header, 320, 72)
    await layout(host(tree, 'sheet-footer'), 320, 176)
    await layout(host(tree, 'milestone-card-scale'), 360, 300)
    await layout(host(tree, 'prompt-sheet'), 272, 400)
    await layout(host(tree, 'milestone-card-preview'), 272, 300)

    const budgetUnderCapLessBodyPadding = 568 * 0.85 - 24 - 72 - 176 - (8 + 24)
    const restBesideCardLessMargins = 400 - 8 - 24 - 300
    const heightLeft = Math.floor(budgetUnderCapLessBodyPadding - restBesideCardLessMargins)
    expect(heightLeft).toBe(110)
    expect(previewScale(tree)).toBeCloseTo(heightLeft / 300)
    expect(previewHeight(tree)).toBeCloseTo(heightLeft)
    await TestRenderer.act(() => { tree.unmount() })
  })
})
