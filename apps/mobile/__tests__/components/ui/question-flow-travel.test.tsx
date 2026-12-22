import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motionDurations, motionLayerTiming } from '@orbit/shared/theme'
import { QuestionFlow } from '@/components/ui/question-flow'
import { entranceOf } from '@/__tests__/support/entrance'
import { renderNavigation } from './navigation-render'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motion.reduced }))

function flow(stepKey: string, direction: 1 | -1 = 1) {
  return <QuestionFlow flow="habit_create" question="Quando?" line={null} stepKey={stepKey} direction={direction}
    position={1} total={2} progressLabel="Passo 1 de 2" backLabel="Voltar" closeLabel="Fechar" onClose={vi.fn()} />
}

function step(tree: ReturnType<typeof renderNavigation>, stepKey: string) {
  const host = tree.hosts().find((node) => node.props.testID === `question-flow-step-${stepKey}`)!
  return { entrance: entranceOf(host), style: host.props.style as StyleProp<ViewStyle> }
}

afterEach(() => { motion.reduced = false })

describe('the travel of a step of the flow frame on Android and iOS', () => {
  it.each([1, -1] as const)('starts the new step one short shift from its place in direction %s', (direction) => {
    const tree = renderNavigation(flow('when'))
    tree.update(flow('time', direction))
    const { entrance, style } = step(tree, 'time')
    expect(entrance).toMatchObject({ shiftX: direction * motionLayerTiming.routeShift, duration: motionDurations.slow })
    expect(StyleSheet.flatten(style).opacity, 'the step can be read from its first frame').toBeGreaterThanOrEqual(0.6)
    tree.unmount()
  })

  it('draws the first step of a flow in its place, and every step under reduced motion', () => {
    const tree = renderNavigation(flow('when'))
    expect(step(tree, 'when').entrance).toBeUndefined()
    motion.reduced = true
    tree.update(flow('time'))
    expect(step(tree, 'time').entrance).toBeUndefined()
    tree.unmount()
  })

  it('moves a return to the first step as any other step change', () => {
    const tree = renderNavigation(flow('when'))
    tree.update(flow('time'))
    tree.update(flow('when', -1))
    expect(step(tree, 'when').entrance).toMatchObject({ shiftX: -motionLayerTiming.routeShift })
    tree.unmount()
  })
})
