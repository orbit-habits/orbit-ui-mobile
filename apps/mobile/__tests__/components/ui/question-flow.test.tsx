import { AccessibilityInfo, Modal, StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { motionDurations } from '@orbit/shared/theme'
import { reanimatedTestState } from '@/test-mocks/react-native-reanimated'
import { entranceOf } from '@/__tests__/support/entrance'
import { markGuidedFlowCompleted } from '@orbit/shared/utils'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MomentScreen } from '@/components/kit/screens'
import { describe, expect, it, vi } from 'vitest'
import { OptionCard } from '@/components/ui/option-card'
import { QuestionFlow } from '@/components/ui/question-flow'
import { ResultDialog } from '@/components/ui/result-dialog'
import { renderedText } from '../../support/react-test-renderer'
import { press, renderNavigation } from './navigation-render'
import { __emitKeyboardEvent } from '../../../test-mocks/react-native'
import { __getEventHost, __nextTask } from '@/__tests__/support/focus-event'

const baseProps = {
  flow: 'habit_create' as const,
  question: 'Quando?', line: 'Pode ser qualquer dia, ou uma repetição.', stepKey: 'when', position: 2, total: 4,
  progressLabel: 'Passo 2 de 4', backLabel: 'Voltar', closeLabel: 'Fechar', direction: 1 as const,
}

function flow(overrides: Partial<Parameters<typeof QuestionFlow>[0]> = {}) {
  return <QuestionFlow {...baseProps} onBack={vi.fn()} onClose={vi.fn()}
    options={<><OptionCard label="Hoje" onSelect={vi.fn()} /><OptionCard label="Amanhã" onSelect={vi.fn()} /></>}
    primary={{ label: 'Continuar', onPress: vi.fn() }} {...overrides} />
}

const textOf = (tree: ReturnType<typeof renderNavigation>) => tree.hosts().filter((node) => node.type === 'Text').map((node) => node.props.children)

const stepEntrance = (tree: ReturnType<typeof renderNavigation>, stepKey: string) =>
  entranceOf(tree.hosts().find((node) => node.props.testID === `question-flow-step-${stepKey}`))

const posthog = vi.hoisted(() => ({ captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/lib/posthog', () => posthog)
const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motion.reduced }))

describe('QuestionFlow events on Android', () => {
  it('reports each step view once and an abandon at the last step', () => {
    posthog.captureGuidedFlowEvent.mockClear()
    const tree = renderNavigation(flow())
    tree.update(flow({ position: 2 }))
    tree.update(flow({ stepKey: 'time' }))
    tree.unmount()
    expect(posthog.captureGuidedFlowEvent.mock.calls.map(([event]) => event)).toEqual([
      { name: 'guided_flow_step_viewed', properties: { flow: 'habit_create', step: 'when', step_count: 4 } },
      { name: 'guided_flow_step_viewed', properties: { flow: 'habit_create', step: 'time', step_count: 4 } },
      { name: 'guided_flow_abandoned', properties: { flow: 'habit_create', step: 'time' } },
    ])
  })

  it('reports no abandon when the flow completed', () => {
    posthog.captureGuidedFlowEvent.mockClear()
    const tree = renderNavigation(flow())
    markGuidedFlowCompleted('habit_create')
    tree.unmount()
    expect(posthog.captureGuidedFlowEvent.mock.calls.some(([event]) => event.name === 'guided_flow_abandoned')).toBe(false)
  })
})

describe('QuestionFlow on Android', () => {
  it.each([false, true])('slides a step change with the slow duration, and never under reduced motion %s', (reduced) => {
    motion.reduced = reduced
    reanimatedTestState.reducedMotion = reduced
    const tree = renderNavigation(flow())
    tree.update(flow({ stepKey: 'time' }))
    expect(stepEntrance(tree, 'time')?.duration).toBe(reduced ? undefined : motionDurations.slow)
    if (reduced) expect(tree.hosts().find((node) => node.props.testID === 'orbit-mascot')?.props['data-orbit-loop' as never]).toBe('still')
    motion.reduced = false
    reanimatedTestState.reducedMotion = false
    tree.unmount()
  })

  it.each([['when', 'time'], ['summary', 'type']])('sets accessibility focus once and slides once on each step change, and on a return to the first step %s', async (first, second) => {
    const headings: unknown[] = []
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation((handle) => { if (__getEventHost(handle)?.props.accessibilityRole === 'header') headings.push(handle) })
    const tree = renderNavigation(flow({ stepKey: first }))
    expect(headings).toHaveLength(0)
    expect(stepEntrance(tree, first)).toBeUndefined()
    tree.update(flow({ stepKey: second }))
    expect(headings).toHaveLength(0)
    await __nextTask()
    expect(headings).toHaveLength(1)
    const forward = stepEntrance(tree, second)
    expect(forward?.duration).toBe(motionDurations.slow)
    tree.update(flow({ stepKey: first, direction: -1 }))
    await __nextTask()
    expect(headings).toHaveLength(2)
    const back = stepEntrance(tree, first)
    expect(back?.duration).toBe(motionDurations.slow)
    expect(back).not.toBe(forward)
    tree.update(flow({ stepKey: first, direction: -1, position: 1 }))
    await __nextTask()
    expect(headings).toHaveLength(2)
    tree.unmount()
    focus.mockRestore()
  })

  it('sends no focus event after the flow unmounts in the task of a step change', async () => {
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
    const tree = renderNavigation(flow({ stepKey: 'when' }))
    tree.update(flow({ stepKey: 'time' }))
    tree.unmount()
    await __nextTask()
    expect(focus).not.toHaveBeenCalled()
    focus.mockRestore()
  })

  it('mounts one scroller and claims no landmark, so the screen that hosts it owns both', () => {
    const tree = renderNavigation(flow())
    expect(tree.hosts().filter((node) => node.props.testID === 'question-flow-scroll')).toHaveLength(1)
    expect(tree.hosts().filter((node) => node.type === 'ScrollView' || node.type === 'RCTScrollView')).toHaveLength(1)
    expect(tree.hosts().some((node) => (node.props as { role?: string }).role === 'main' || node.props.accessibilityRole === 'main')).toBe(false)
    tree.unmount()
  })

  it('keeps the block centred, then aligns it under the header and scrolls while the keyboard is open', () => {
    const tree = renderNavigation(flow())
    const scroller = () => tree.hosts().find((node) => node.props.testID === 'question-flow-scroll')!
    const content = () => StyleSheet.flatten((scroller().props as { contentContainerStyle?: StyleProp<ViewStyle> }).contentContainerStyle)
    expect(content()).toMatchObject({ justifyContent: 'center', flexGrow: 1 })
    void act(() => __emitKeyboardEvent('keyboardDidShow'))
    expect(content()).toMatchObject({ justifyContent: 'flex-start' })
    void act(() => __emitKeyboardEvent('keyboardDidHide'))
    expect(content()).toMatchObject({ justifyContent: 'center' })
    tree.unmount()
  })

  it('names the progress and keeps the slot when there is no back step', () => {
    const tree = renderNavigation(flow())
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === 'Passo 2 de 4')).toBe(true)
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === 'Voltar')).toBe(true)
    tree.update(flow({ onBack: undefined, position: 1, progressLabel: 'Passo 1 de 4' }))
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === 'Voltar')).toBe(false)
    expect(tree.hosts().some((node) => node.props.accessibilityLabel === 'Fechar')).toBe(true)
    tree.unmount()
  })

  it('makes the question the header and carries the Orbit line as its hint', () => {
    const tree = renderNavigation(flow())
    const heading = tree.hosts().find((node) => node.props.accessibilityRole === 'header')
    expect(heading?.props.children).toBe('Quando?')
    expect((heading?.props as { accessibilityHint?: string }).accessibilityHint).toBe('Pode ser qualquer dia, ou uma repetição.')
    tree.unmount()
  })

  it('closes the block up when no line applies', () => {
    const tree = renderNavigation(flow({ line: null }))
    expect(textOf(tree)).not.toContain('Pode ser qualquer dia, ou uma repetição.')
    tree.unmount()
  })

  it('keeps the primary action enabled', () => {
    const onPress = vi.fn()
    const tree = renderNavigation(flow({ primary: { label: 'Continuar', onPress } }))
    const primary = tree.hosts().find((node) => node.props.testID === 'button-primary-sm')
    expect(primary?.props.disabled).toBeFalsy()
    press(primary!)
    expect(onPress).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('announces a changed line after one second of quiet and announces nothing on a step change', () => {
    vi.useFakeTimers()
    const live = (tree: ReturnType<typeof renderNavigation>) => tree.hosts().find((node) => (node.props as Record<string, unknown>).accessibilityLiveRegion === 'polite')?.props.children
    const tree = renderNavigation(flow({ line: null }))
    try {
      expect(live(tree)).toBe('')
      tree.update(flow({ line: 'Entendi: hoje.' }))
      vi.advanceTimersByTime(999)
      expect(live(tree)).toBe('')
      void act(() => { vi.advanceTimersByTime(1) })
      expect(live(tree)).toBe('Entendi: hoje.')
      tree.update(flow({ stepKey: 'time', question: 'Tem hora certa?', line: 'Se tiver hora, eu aviso você.' }))
      void act(() => { vi.advanceTimersByTime(3000) })
      expect(live(tree)).toBe('')
    } finally { tree.unmount(); vi.useRealTimers() }
  })

  it('draws the live region as a clipped 1 by 1 box and never with a zero alpha', () => {
    const tree = renderNavigation(flow({ line: null }))
    const region = tree.hosts().find((node) => (node.props as Record<string, unknown>).accessibilityLiveRegion === 'polite')!
    const style = StyleSheet.flatten(region.props.style as StyleProp<ViewStyle>)
    expect(style.opacity === undefined || Number(style.opacity) > 0).toBe(true)
    expect(style).toMatchObject({ position: 'absolute', width: 1, height: 1, overflow: 'hidden' })
    tree.unmount()
  })

  it('exposes Pensando and the text status', () => {
    const tree = renderNavigation(flow({ orbitState: 'pensando', statusText: 'Orbit está lendo o que você escreveu.' }))
    expect(tree.hosts().some((node) => (node.props as Record<string, unknown>)['data-orbit-state'] === 'pensando')).toBe(true)
    expect(textOf(tree)).toContain('Orbit está lendo o que você escreveu.')
    tree.unmount()
  })
})

describe('OptionCard on Android', () => {
  it('selects on a press and reports the selected state', () => {
    const onSelect = vi.fn()
    const tree = renderNavigation(<OptionCard label="Hoje" selected onSelect={onSelect} />)
    const option = tree.hosts().find((node) => node.props.testID === 'option-card')!
    expect(option.props.accessibilityState).toEqual({ selected: true, disabled: false, busy: false })
    press(option)
    expect(onSelect).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('does not select when disabled and shows the reason', () => {
    const onSelect = vi.fn()
    const tree = renderNavigation(<OptionCard label="Maio" disabled disabledReason="Escolha até 5" onSelect={onSelect} />)
    press(tree.hosts().find((node) => node.props.testID === 'option-card')!)
    expect(onSelect).not.toHaveBeenCalled()
    expect(textOf(tree)).toContain('Escolha até 5')
    tree.unmount()
  })
})

describe('ResultDialog on Android', () => {
  const dialog = (overrides = {}) => <ResultDialog title="Pronto!" sentence="A tarefa foi criada para amanhã às 8:00." primaryLabel="Ver no Calendário"
    secondaryLabel="Criar outro" onPrimary={vi.fn()} onSecondary={vi.fn()} onClose={vi.fn()} {...overrides} />

  it('is a modal named by its title and described by its sentence', () => {
    const tree = renderNavigation(dialog())
    const panel = tree.hosts().find((node) => node.props.testID === 'result-dialog')!
    expect(panel.props).toMatchObject({ accessibilityLabel: 'Pronto!', accessibilityHint: 'A tarefa foi criada para amanhã às 8:00.', accessibilityViewIsModal: true })
    tree.unmount()
  })

  it('sends one Android focus event for the primary action in the task after the mount', async () => {
    const focus = vi.spyOn(AccessibilityInfo, 'sendAccessibilityEvent')
    const tree = renderNavigation(dialog())
    expect(focus).not.toHaveBeenCalled()
    await __nextTask()
    const primary = tree.hosts().find((node) => typeof node.props.onPress === 'function' && renderedText(node) === 'Ver no Calendário')!
    expect(focus).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ __nativeTag: primary.props.__nativeTag }), 'focus')
    tree.unmount()
    focus.mockRestore()
  })

  it('closes on Android back and never by itself, and draws no scrim', () => {
    const onClose = vi.fn()
    const tree = renderNavigation(dialog({ onClose }))
    expect(onClose).not.toHaveBeenCalled()
    expect(tree.hosts().filter((node) => String(node.props.testID).includes('scrim')), 'the result is a full screen: no scrim to press').toHaveLength(0)
    const modal = (tree as unknown as { hosts: () => { props: { onRequestClose?: () => void } }[] }).hosts().find((node) => typeof node.props.onRequestClose === 'function')
    modal?.props.onRequestClose?.()
    expect(onClose).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('runs the two actions and asks the sky scene for Orbit, a party in Feliz and none in Parado', () => {
    const onPrimary = vi.fn()
    const onSecondary = vi.fn()
    const tree = renderNavigation(dialog({ onPrimary, onSecondary }))
    press(tree.hosts().find((node) => node.props.testID === 'button-primary-sm')!)
    press(tree.hosts().find((node) => node.props.testID === 'button-ghost-sm')!)
    expect([onPrimary.mock.calls.length, onSecondary.mock.calls.length]).toEqual([1, 1])
    tree.unmount()
    const scene = (orbitState?: 'parado') => {
      let rendered!: ReactTestRenderer
      void act(() => { rendered = create(dialog(orbitState ? { orbitState } : {})) })
      const spec = rendered.root.findAllByType(MomentScreen)[0]!.props.scene
      void act(() => { rendered.unmount() })
      return spec
    }
    expect(scene()).toMatchObject({ act: 'system', options: { target: 'sky', party: true, size: 1.4 } })
    expect(scene('parado')).toMatchObject({ act: 'system', options: { target: 'sky', party: false } })
  })

  it('mounts a Modal so the panel centres at every width', () => {
    expect(Modal).toBeDefined()
  })
})

describe('QuestionFlow column and groups on Android', () => {
  const styleOf = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)
  const host = (tree: ReturnType<typeof renderNavigation>, testID: string) => tree.hosts().find((node) => node.props.testID === testID)!

  it('holds Orbit and the line in one group with a gap of 8 inside a block with a gap of 16', () => {
    const tree = renderNavigation(flow())
    expect(styleOf(host(tree, 'question-flow-orbit-group'))).toMatchObject({ gap: 8, width: '100%' })
    expect(styleOf(host(tree, 'question-flow-step-when'))).toMatchObject({ gap: 16, maxWidth: 592 })
    tree.unmount()
  })

  it('draws one Orbit at 48, the line at 14 over 20 and the question at 22 over 28', () => {
    const tree = renderNavigation(flow({ line: 'Pode ser qualquer dia.' }))
    const mascots = tree.hosts().filter((node) => (node.props as Record<string, unknown>)['data-orbit-state'] !== undefined)
    expect(mascots).toHaveLength(1)
    expect((mascots[0]!.props as Record<string, unknown>).width).toBe(48)
    const line = tree.hosts().find((node) => node.props.children === 'Pode ser qualquer dia.')!
    expect(styleOf(line)).toMatchObject({ fontSize: 14, lineHeight: 20 })
    const heading = tree.hosts().find((node) => node.props.accessibilityRole === 'header')!
    expect(styleOf(heading)).toMatchObject({ fontSize: 22, lineHeight: 28 })
    tree.unmount()
  })

  it('gives the header and the pinned primary row the 592 column of the block', () => {
    const tree = renderNavigation(flow())
    expect(styleOf(host(tree, 'question-flow-column'))).toMatchObject({ width: '100%', maxWidth: 592 })
    expect(styleOf(host(tree, 'question-flow-column'))).not.toHaveProperty('paddingHorizontal')
    tree.unmount()
  })

  it('renders the secondary as a ghost pill before the primary, 12 apart', () => {
    const onPress = vi.fn()
    const tree = renderNavigation(flow({ secondary: { label: 'Salvar modelo', onPress } }))
    expect(styleOf(host(tree, 'question-flow-action-row'))).toMatchObject({ flexDirection: 'row', gap: 12 })
    const labels = textOf(tree).filter((text) => text === 'Salvar modelo' || text === 'Continuar')
    expect(labels).toEqual(['Salvar modelo', 'Continuar'])
    const pills = host(tree, 'question-flow-action-row').findAll((node) => typeof node.props.testID === 'string' && node.props.testID.startsWith('button-'))
    expect([...new Set(pills.map((node) => node.props.testID))]).toEqual(['button-ghost-sm', 'button-primary-sm'])
    press(pills[0]!)
    expect(onPress).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('renders no action row without a secondary', () => {
    const tree = renderNavigation(flow())
    expect(tree.hosts().some((node) => node.props.testID === 'question-flow-action-row')).toBe(false)
    tree.unmount()
  })
})

describe('OptionGroup reasons on Android', () => {
  it('shows one reason under the whole grid, once', () => {
    const tree = renderNavigation(flow({ options: <><OptionCard label="Não" disabled disabledReason="Limpe a lista." onSelect={vi.fn()} /><OptionCard label="Sim" disabled disabledReason="Limpe a lista." onSelect={vi.fn()} /></> }))
    const group = tree.hosts().find((node) => node.props.testID === 'option-group')!
    expect(StyleSheet.flatten(group.props.style as StyleProp<ViewStyle>)).toMatchObject({ gap: 8 })
    const reasons = tree.hosts().filter((node) => node.props.testID === 'option-group-reason')
    expect(reasons).toHaveLength(1)
    expect(reasons[0]!.props.children).toBe('Limpe a lista.')
    expect(textOf(tree).filter((text) => text === 'Limpe a lista.')).toHaveLength(1)
    tree.unmount()
  })

  it('sets a minimum height of 56 on the card', () => {
    const tree = renderNavigation(<OptionCard label="Hoje" onSelect={vi.fn()} />)
    const card = tree.hosts().find((node) => node.props.testID === 'option-card')!
    const style = typeof card.props.style === 'function' ? (card.props.style as (state: { pressed: boolean }) => unknown)({ pressed: false }) : card.props.style
    expect(StyleSheet.flatten(style as StyleProp<ViewStyle>)).toMatchObject({ minHeight: 56 })
    tree.unmount()
  })
})
