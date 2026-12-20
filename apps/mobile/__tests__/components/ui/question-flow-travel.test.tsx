import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { motionDurations, motionLayerTiming } from '@orbit/shared/theme'
import { QuestionFlow } from '@/components/ui/question-flow'
import type { Keyframe } from '@/test-mocks/react-native-reanimated'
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
  return host.props as { entering?: Keyframe; style?: StyleProp<ViewStyle> }
}

afterEach(() => { motion.reduced = false })

describe('the travel of a step of the flow frame on Android and iOS', () => {
  it.each([1, -1] as const)('starts the new step one short shift from its place in direction %s', (direction) => {
    const tree = renderNavigation(flow('when'))
    tree.update(flow('time', direction))
    const { entering, style } = step(tree, 'time')
    expect(entering?.definitions[0]).toEqual({ opacity: 0, transform: [{ translateX: direction * motionLayerTiming.routeShift }] })
    expect(entering?.definitions[100]).toMatchObject({ opacity: 1, transform: [{ translateX: 0 }] })
    expect(entering?.durationMs).toBe(motionDurations.slow)
    expect(StyleSheet.flatten(style).transform).toBeUndefined()
    tree.unmount()
  })

  it('draws the first step of a flow in its place, and every step under reduced motion', () => {
    const tree = renderNavigation(flow('when'))
    expect(step(tree, 'when').entering).toBeUndefined()
    motion.reduced = true
    tree.update(flow('time'))
    expect(step(tree, 'time').entering).toBeUndefined()
    tree.unmount()
  })

  it('moves a return to the first step as any other step change', () => {
    const tree = renderNavigation(flow('when'))
    tree.update(flow('time'))
    tree.update(flow('when', -1))
    expect(step(tree, 'when').entering?.definitions[0]).toMatchObject({ transform: [{ translateX: -motionLayerTiming.routeShift }] })
    tree.unmount()
  })
})
