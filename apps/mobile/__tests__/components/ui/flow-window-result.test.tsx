import { Keyboard, Text } from 'react-native'
import { act } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { FlowScreen } from '@/components/ui/flow-screen'
import { ResultDialog } from '@/components/ui/result-dialog'
import { AppToast } from '@/components/ui/app-toast'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { nativeWindows, renderNavigation } from './navigation-render'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => motion.reduced }))

type Tree = ReturnType<typeof renderNavigation>

const byTestId = (tree: Tree, testID: string) => tree.hosts().find((node) => node.props.testID === testID)

function result(overrides: Partial<Parameters<typeof ResultDialog>[0]> = {}) {
  return <ResultDialog title="Pronto!" sentence="A tarefa foi criada para amanhã às 8:00." primaryLabel="Ver Hoje" orbitState="parado" onPrimary={vi.fn()} onClose={vi.fn()} {...overrides} />
}

function flow(resultNode?: React.ReactNode, onDismiss = vi.fn()) {
  return <FlowScreen label="Criar" onDismiss={onDismiss} result={resultNode}><Text>Quando?</Text></FlowScreen>
}

describe('the result dialog of a flow on Android and iOS', () => {
  it('registers its open window, so the Orbit of the page stops behind it, and lets it go on close', () => {
    const tree = renderNavigation(flow())
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    tree.update(<FlowScreen label="Criar" open={false} onDismiss={vi.fn()}><Text>Quando?</Text></FlowScreen>)
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
    tree.update(flow())
    tree.unmount()
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
  })

  it('registers nothing for a flow that is a route of the app, which has no window over the page', () => {
    const tree = renderNavigation(<FlowScreen label="Criar" presentation="route" onDismiss={vi.fn()}><Text>Quando?</Text></FlowScreen>)
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
    tree.unmount()
  })

  it('draws inside the window of the flow, so no second Modal presents over the one that is presented', () => {
    const tree = renderNavigation(flow())
    expect(nativeWindows(tree)).toHaveLength(1)
    expect(byTestId(tree, 'result-dialog')).toBeUndefined()
    tree.update(flow(result()))
    expect(nativeWindows(tree)).toHaveLength(1)
    expect(byTestId(tree, 'result-dialog')).toBeDefined()
    tree.unmount()
  })

  it('draws a toast once, inside the window of the flow, because the window covers the shell', () => {
    const shown = (tree: Tree) => tree.hosts().filter((node) => node.props.testID === 'toast-neutral' || node.props.testID === 'toast-lost')
    const tree = renderNavigation(<><AppToast placement="slot" />{flow()}</>)
    void act(() => { useAppToastStore.getState().showError('That reminder already exists.') })
    expect(shown(tree)).toHaveLength(1)
    const window = nativeWindows(tree)[0]!
    expect(window.findAll((node) => node.props.testID === shown(tree)[0]!.props.testID).length).toBeGreaterThan(0)
    tree.update(<AppToast placement="slot" />)
    expect(shown(tree)).toHaveLength(1)
    void act(() => { useAppToastStore.setState({ currentToast: null, queue: [] }) })
    tree.unmount()
  })

  it('keeps its own Modal when no flow window holds it', () => {
    const tree = renderNavigation(result())
    expect(nativeWindows(tree)).toHaveLength(1)
    expect(byTestId(tree, 'result-dialog')).toBeDefined()
    tree.unmount()
  })

  it('sends the Android back press to the result while it shows, and to the flow after it closes', () => {
    const onDismiss = vi.fn()
    const onClose = vi.fn()
    const tree = renderNavigation(flow(result({ onClose }), onDismiss))
    expect(nativeWindows(tree)).toHaveLength(1)
    const back = () => nativeWindows(tree)[0]!.props.onRequestClose?.()
    back()
    expect([onClose.mock.calls.length, onDismiss.mock.calls.length]).toEqual([1, 0])
    tree.update(flow(undefined, onDismiss))
    back()
    expect([onClose.mock.calls.length, onDismiss.mock.calls.length]).toEqual([1, 1])
    tree.unmount()
  })

  it('hides the flow from assistive technology while the result shows, and shows it again after', () => {
    const tree = renderNavigation(flow())
    const hidden = () => ({ elements: byTestId(tree, 'flow-screen')!.props.accessibilityElementsHidden, importance: byTestId(tree, 'flow-screen')!.props.importantForAccessibility })
    expect(byTestId(tree, 'flow-screen')!.props.accessibilityViewIsModal).toBe(true)
    expect(hidden()).toEqual({ elements: false, importance: 'auto' })
    tree.update(flow(result()))
    expect(byTestId(tree, 'flow-screen')!.props.accessibilityViewIsModal).toBe(false)
    expect(hidden()).toEqual({ elements: true, importance: 'no-hide-descendants' })
    tree.update(flow())
    expect(hidden()).toEqual({ elements: false, importance: 'auto' })
    tree.unmount()
  })

  it('keeps the result dialog itself reachable for assistive technology', () => {
    const tree = renderNavigation(flow(result()))
    expect(byTestId(tree, 'result-dialog')!.props.accessibilityViewIsModal).toBe(true)
    expect(byTestId(tree, 'result-dialog')!.props.importantForAccessibility).not.toBe('no-hide-descendants')
    tree.unmount()
  })

  it('puts the keyboard away when the result opens, because the field it belonged to is under the scrim', () => {
    const dismiss = vi.spyOn(Keyboard, 'dismiss').mockImplementation(() => {})
    const tree = renderNavigation(flow())
    expect(dismiss).not.toHaveBeenCalled()
    tree.update(flow(result()))
    expect(dismiss).toHaveBeenCalledTimes(1)
    tree.unmount()
    dismiss.mockRestore()
  })

  it.each([false, true])('fades in as a window of its own, and not under reduced motion %s', (reduced) => {
    motion.reduced = reduced
    const tree = renderNavigation(result())
    expect((nativeWindows(tree)[0]!.props as { animationType?: string }).animationType).toBe(reduced ? 'none' : 'fade')
    tree.unmount()
    motion.reduced = false
  })
})
