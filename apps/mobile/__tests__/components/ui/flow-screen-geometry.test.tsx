import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FlowScreen } from '@/components/ui/flow-screen'
import { MomentScreen } from '@/components/kit/screens'
import { FlowTop } from '@/components/kit/top-bar'
import { createTokensV2 } from '@/lib/theme'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-native-safe-area-context', async () => ({
  useSafeAreaInsets: () => ({ top: 24, right: 0, bottom: 24, left: 0 }),
  SafeAreaView: (await import('react-native')).View,
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))

afterEach(() => { __resetTestHostConfig() })

type Tree = ReturnType<typeof renderer.create>
type Kids = { children: { props: Record<string, unknown> }[] }
const kids = (node: unknown) => (node as Kids).children
const style = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>)

function mount(element: React.ReactElement) {
  let tree!: Tree
  void renderer.act(() => { tree = renderer.create(element) })
  return { tree, hosts: () => tree.root.findAll((node) => typeof node.type === 'string'), unmount: () => void renderer.act(() => tree.unmount()) }
}

describe('FlowTop at 360 by 640', () => {
  const top = (props: Partial<React.ComponentProps<typeof FlowTop>> = {}) => <FlowTop position={2} total={4} progressLabel="Step 2 of 4" onBack={vi.fn()} backLabel="Back" onClose={vi.fn()} closeLabel="Close" {...props} />

  it('holds the back button, one point for each step and the close button in one row of 44 or more', () => {
    __setWindowDimensions({ width: 360, height: 640, scale: 1, fontScale: 1 })
    const view = mount(top())
    try {
      const buttons = view.hosts().filter((node) => node.props.accessibilityRole === 'button')
      expect(buttons.map((node) => node.props.accessibilityLabel)).toEqual(['Back', 'Close'])
      for (const button of buttons) expect(style(button)).toMatchObject({ width: 44, height: 44 })
      const row = view.hosts().find((node) => style(node).flexDirection === 'row' && style(node).minHeight !== undefined)!
      expect(Number(style(row).minHeight)).toBeGreaterThanOrEqual(44)
      const bar = view.hosts().find((node) => node.props.accessibilityRole === 'progressbar')!
      expect(bar.props.accessibilityLabel).toBe('Step 2 of 4')
      const points = kids(bar)
      expect(points).toHaveLength(4)
      expect(points.map((point) => style(point).width)).toEqual([6, 20, 6, 6])
      const tokens = createTokensV2('orange', 'dark')
      expect(points.map((point) => style(point).backgroundColor)).toEqual([tokens.fg1, tokens.fg1, tokens.trackEmpty, tokens.trackEmpty])
    } finally { view.unmount() }
  })

  it('keeps the points in the middle with a 44 spacer when there is no back or no close', () => {
    const view = mount(top({ onBack: undefined, onClose: undefined }))
    try {
      expect(view.hosts().filter((node) => node.props.accessibilityRole === 'button')).toHaveLength(0)
      const row = view.hosts().find((node) => style(node).flexDirection === 'row' && style(node).minHeight !== undefined)!
      const children = kids(row)
      expect(children).toHaveLength(3)
      expect([style(children[0]!).width, style(children[2]!).width]).toEqual([44, 44])
      expect(style(children[1]!).flex).toBe(1)
    } finally { view.unmount() }
  })

  it('draws no points for a flow of one step', () => {
    const view = mount(top({ total: 1, position: 1 }))
    try { expect(kids(view.hosts().find((node) => node.props.accessibilityRole === 'progressbar'))).toHaveLength(0) } finally { view.unmount() }
  })

  it('reports each press once', () => {
    const onBack = vi.fn()
    const onClose = vi.fn()
    const view = mount(top({ onBack, onClose }))
    try {
      for (const button of view.hosts().filter((node) => node.props.accessibilityRole === 'button')) void renderer.act(() => (button.props.onPress as () => void)())
      expect(onBack).toHaveBeenCalledTimes(1)
      expect(onClose).toHaveBeenCalledTimes(1)
    } finally { view.unmount() }
  })
})

describe('FlowScreen at 360 by 640', () => {
  const tokens = createTokensV2('orange', 'dark')
  const screen = (props: Partial<React.ComponentProps<typeof FlowScreen>> = {}) => (
    <FlowScreen label="Create habit" onDismiss={vi.fn()} presentation="route" {...props}>
      <View testID="flow-top-slot" /><Text>Question</Text><View testID="flow-foot" />
    </FlowScreen>
  )
  const root = (view: ReturnType<typeof mount>) => view.hosts().find((node) => node.props.testID === 'flow-screen')!

  it('fills the window to its edge on the paper, with its name, so no strip of another color stands under a page', () => {
    __setWindowDimensions({ width: 360, height: 640, scale: 1, fontScale: 1 })
    const view = mount(screen())
    try {
      expect(root(view).props.accessibilityLabel).toBe('Create habit')
      expect(style(root(view))).toMatchObject({ flex: 1, backgroundColor: tokens.bg })
      expect(style(root(view)).paddingBottom).toBeUndefined()
      expect(view.hosts().some((node) => node.props.testID === 'flow-foot')).toBe(true)
    } finally { view.unmount() }
  })

  it.each(['page', 'moment'] as const)('keeps the ways of a full page above the system bar on the paper %s', (paper) => {
    __setWindowDimensions({ width: 360, height: 640, scale: 1, fontScale: 1 })
    const view = mount(<FlowScreen label="Create habit" onDismiss={vi.fn()} presentation="route"><MomentScreen paper={paper} title="Question" scene={undefined} ways={<Text>Continue</Text>} /></FlowScreen>)
    try {
      const pads = view.hosts().map((node) => Number((StyleSheet.flatten(node.props.style as StyleProp<ViewStyle> | undefined) as ViewStyle | undefined)?.paddingBottom ?? 0))
      expect(Math.max(...pads)).toBeGreaterThanOrEqual(24)
      expect(pads.filter((pad) => pad >= 24)).toHaveLength(1)
    } finally { view.unmount() }
  })

  it('is one modal window on an overlay, closed by the system back, and hides itself from a screen reader while a result shows', () => {
    const onDismiss = vi.fn()
    const view = mount(screen({ presentation: 'overlay', onDismiss }))
    try {
      expect(root(view).props.accessibilityViewIsModal).toBe(true)
      const modal = view.tree.root.findAll((node) => typeof node.props.onRequestClose === 'function')[0]!
      void renderer.act(() => (modal.props.onRequestClose as () => void)())
      expect(onDismiss).toHaveBeenCalledTimes(1)
    } finally { view.unmount() }
    const withResult = mount(screen({ presentation: 'route', result: <Text>Done</Text> }))
    try {
      expect(root(withResult).props.accessibilityElementsHidden).toBe(true)
      expect(root(withResult).props.importantForAccessibility).toBe('no-hide-descendants')
    } finally { withResult.unmount() }
  })

  it('keeps its window closed while it is not open', () => {
    const view = mount(screen({ presentation: 'overlay', open: false }))
    try {
      const modal = view.tree.root.findAll((node) => typeof node.props.onRequestClose === 'function')[0]!
      expect(modal.props.visible).toBe(false)
    } finally { view.unmount() }
  })
})
