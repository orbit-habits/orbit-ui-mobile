import type { ReactElement } from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import { motionDurations } from '@orbit/shared/theme'
import { TodayQuietLine } from '@/components/today/today-quiet-line'
import { withTimingCalls } from '@/test-mocks/react-native-reanimated'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motion.reduced }))

const TestRenderer = require('react-test-renderer')

interface TestNode {
  readonly type: unknown
  readonly props: Readonly<Record<string, unknown>>
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}

function render(element: ReactElement): { root: TestNode; update(next: ReactElement): void } {
  let tree: { root: TestNode; update(next: ReactElement): void } | undefined
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree!
}

function hostByTestId(root: TestNode, testID: string): TestNode {
  return root.findAll((node) => typeof node.type === 'string' && node.props.testID === testID)[0]!
}

const flat = <T,>(node: TestNode) => StyleSheet.flatten(node.props.style as StyleProp<T>)

beforeEach(() => { enableTestFlags('orbit_guided_flows') })
afterEach(() => { motion.reduced = false; withTimingCalls.length = 0 })

describe('the quiet line of Orbit under the day row', () => {
  it('is one press target that names the sentence and says where it goes', () => {
    const tree = render(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" onPress={vi.fn()} />)
    const slot = hostByTestId(tree.root, 'today-astra-slot')
    expect(slot.props.accessibilityRole).toBe('button')
    expect(slot.props.accessibilityLabel).toBe('Nada marcado nesse dia.')
    expect(slot.props.accessibilityHint).toBe('Abrir conversa')
    expect(flat<ViewStyle>(slot).minHeight).toBeGreaterThanOrEqual(44)
    expect(slot.props.disabled).toBe(false)
  })

  it('keeps a disabled line off the press and a busy line announced', () => {
    const tree = render(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" disabled busy announce />)
    const slot = hostByTestId(tree.root, 'today-astra-slot')
    expect(slot.props.disabled).toBe(true)
    expect(slot.props.accessibilityState).toMatchObject({ disabled: true, busy: true })
    expect(slot.props.accessibilityLiveRegion).toBe('polite')
  })

  it('sets the sentence in two lines or fewer, and draws a wait of the same room in place of it', () => {
    const tree = render(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" />)
    const sentence = tree.root.findAll((node) => node.type === 'Text' && node.props.children === 'Nada marcado nesse dia.')[0]!
    expect(sentence.props.numberOfLines).toBe(2)
    expect(flat<TextStyle>(sentence).fontSize).toBeGreaterThanOrEqual(15)
    const waiting = render(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" loading />)
    expect(hostByTestId(waiting.root, 'summary-skeleton')).toBeDefined()
    expect(waiting.root.findAll((node) => node.type === 'Text' && node.props.children === 'Nada marcado nesse dia.')).toHaveLength(0)
  })

  it('holds the room of two lines for a one line sentence, the same as the wait, so the row below does not move', () => {
    const settled = render(<TodayQuietLine text="Sua rotina mudou." destination="Abrir conversa" />)
    const sentenceRoom = flat<ViewStyle>(hostByTestId(settled.root, 'today-astra-sentence')).minHeight
    const waiting = render(<TodayQuietLine text="Sua rotina mudou." destination="Abrir conversa" loading />)
    const waitRoom = flat<ViewStyle>(hostByTestId(waiting.root, 'summary-skeleton')).minHeight
    expect(sentenceRoom).toBeGreaterThan(0)
    expect(sentenceRoom).toBe(waitRoom)
    expect(sentenceRoom).toBeGreaterThanOrEqual(2 * 15 * 1.4)
  })

  it('fades a changed sentence in on the micro duration, never the first one', () => {
    const tree = render(<TodayQuietLine text="Dia 2: tudo feito." destination="Abrir conversa" />)
    const first = withTimingCalls.length
    TestRenderer.act(() => tree.update(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" />))
    expect(withTimingCalls.slice(first)).toContainEqual(expect.objectContaining({ value: 1, config: expect.objectContaining({ duration: motionDurations.micro }) }))
  })

  it('swaps the sentence at once under reduced motion', () => {
    motion.reduced = true
    const tree = render(<TodayQuietLine text="Dia 2: tudo feito." destination="Abrir conversa" />)
    const first = withTimingCalls.length
    TestRenderer.act(() => tree.update(<TodayQuietLine text="Nada marcado nesse dia." destination="Abrir conversa" />))
    expect(withTimingCalls).toHaveLength(first)
    expect(hostByTestId(tree.root, 'today-astra-slot').props.accessibilityLabel).toBe('Nada marcado nesse dia.')
  })
})
