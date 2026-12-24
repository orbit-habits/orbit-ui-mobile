import React from 'react'
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { OptionCard } from '@/components/ui/option-card'
import { QuestionFlow } from '@/components/ui/question-flow'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))

const HEIGHT = 915
const TEXT_WIDTH = 100
let tree: GeometryTree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

type Primary = { label: string; onPress: () => void; variant?: 'ghost'; reserved?: boolean }

async function measure(width: number, primary: Primary = { label: 'Continuar', onPress: () => {} }) {
  if (tree) { await act(() => tree!.unmount()); tree = null }
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  await act(() => {
    tree = create(
      <View style={{ width, height: HEIGHT }}>
        <QuestionFlow flow="habit_create" stepKey="when" direction={1} question="Quando?" line="Pode ser qualquer dia." position={2} total={4}
          progressLabel="Passo 2 de 4" backLabel="Voltar" closeLabel="Fechar" onBack={() => {}} onClose={() => {}}
          options={<><OptionCard label="Hoje" onSelect={() => {}} /><OptionCard label="Amanhã" onSelect={() => {}} /></>}
          primary={primary} />
      </View>,
    )
  })
  const boxes = measureSafeArea(tree!.toJSON(), (host) => {
    if (host.props.testID === 'question-flow-step-when') return 'block'
    return typeof host.props.testID === 'string' && host.props.testID.startsWith('button-') ? 'primary' : undefined
  }, { width, height: HEIGHT })
  const hosts = (id: string) => tree!.root.findAll((node) => typeof node.type === 'string' && String(node.props.testID).startsWith(id)) as unknown as
    { props: { style?: StyleProp<ViewStyle>; pointerEvents?: string; importantForAccessibility?: string; focusable?: boolean } }[]
  return { block: boxes.get('block')!, primary: boxes.get('primary')!, reserved: hosts('question-flow-reserved-action')[0], focusable: hosts('button-').at(-1)!.props.focusable }
}

describe('the primary action of the question flow on Android', () => {
  it.each([320, 360, 384, 412])('takes the full width inside the gutters in the compact shell at %i px', async (width) => {
    const { primary } = await measure(width)
    expect(primary.width).toBe(width - 32)
  })

  it('hugs its label at 1024 and above, at most 360 wide, in the centre under the block', async () => {
    const { block, primary } = await measure(1352)
    expect(primary.width).toBeLessThanOrEqual(360)
    expect(primary.width).toBeLessThan(TEXT_WIDTH * 2)
    expect(primary.width).toBeGreaterThan(TEXT_WIDTH)
    expect(Math.abs(primary.left + primary.width / 2 - (block.left + block.width / 2))).toBeLessThanOrEqual(1)
  })

  it.each([360, 1352])('holds the place of a reserved Continue, hidden and out of reach, where the shown Continue lands at %i px', async (width) => {
    const shown = await measure(width)
    const held = await measure(width, { label: 'Continuar', onPress: () => {}, reserved: true })
    expect(held.primary).toEqual(shown.primary)
    expect(held.reserved, 'the reserved action has its own hidden wrapper').toBeDefined()
    expect([StyleSheet.flatten(held.reserved!.props.style).opacity, held.reserved!.props.pointerEvents, held.reserved!.props.importantForAccessibility, held.focusable, shown.focusable])
      .toEqual([0, 'none', 'no-hide-descendants', false, true])
    expect(shown.reserved).toBeUndefined()
  })

  it.each([360, 1352])('keeps one box when the ghost Continue of the When step turns primary at %i px', async (width) => {
    const ghost = await measure(width, { label: 'Continuar', onPress: () => {}, variant: 'ghost' })
    const filled = await measure(width)
    const centre = (box: { left: number; width: number }) => box.left + box.width / 2
    expect(ghost.primary, 'same row and height, so the action does not jump').toMatchObject({ top: filled.primary.top, bottom: filled.primary.bottom })
    expect(centre(ghost.primary), 'the same centre').toBeCloseTo(centre(filled.primary), 0)
    if (width < 1024) expect(ghost.primary).toEqual(filled.primary)
    else expect(ghost.primary.width).toBeLessThanOrEqual(filled.primary.width)
  })
})
