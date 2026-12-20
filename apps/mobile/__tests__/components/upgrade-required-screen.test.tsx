import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import { UpgradeRequiredScreen } from '@/components/upgrade-required-screen'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { useUIStore } from '@/stores/ui-store'
import { markUpgradeRequired, useVersionGateStore } from '@/stores/version-gate-store'
import { OverlayHost } from '@/components/ui/overlay-host'

interface TestNode {
  type: unknown
  props: {
    children?: unknown
    onPress?: (...args: unknown[]) => unknown
    [key: string]: unknown
  }
}

interface TestTreeRoot extends TestNode {
  findAll(predicate: (node: TestNode) => boolean): TestNode[]
}

interface TestInstance {
  root: TestTreeRoot
  unmount(): void
}

interface TestRendererApi {
  create(element: React.ReactNode): TestInstance
  act(callback: () => Promise<void> | void): Promise<void>
}


const TestRenderer: TestRendererApi = require('react-test-renderer')
const mountedTrees: TestInstance[] = []

function renderBlocker() {
  const tree = TestRenderer.create(<OverlayHost><UpgradeRequiredScreen /></OverlayHost>)
  mountedTrees.push(tree)
  return tree
}

const openUrlMock = vi.hoisted(() => vi.fn(() => Promise.resolve()))

vi.mock('react-native', async () => ({
  ...await import('../../test-mocks/react-native'),
  Linking: { openURL: openUrlMock },
}))
vi.mock('expo-constants', () => ({
  default: { expoConfig: require('../../app.config.js')() },
}))

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  ClipPath: 'ClipPath',
  Defs: 'Defs',
  G: 'G',
  Path: 'Path',
}))

vi.unmock('@/lib/use-app-theme')

function findPressables(root: TestTreeRoot): TestNode[] {
  return root.findAll(
    (node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button',
  )
}

describe('UpgradeRequiredScreen', () => {
  beforeEach(() => {
    openUrlMock.mockReset().mockResolvedValue(undefined)
    vi.stubEnv('ORBIT_APP_VARIANT', 'production')
    Constants.expoConfig = require('../../app.config.js')()
    Object.assign(Platform, { OS: 'android' })
    useVersionGateStore.setState({ upgradeRequired: false, minVersion: null })
    useUIStore.setState({ openOverlayIds: [] })
  })

  afterEach(async () => {
    await TestRenderer.act(() => { for (const tree of mountedTrees.splice(0)) tree.unmount() })
    Object.assign(Platform, { OS: 'android' })
    vi.unstubAllEnvs()
  })

  it('renders nothing when no upgrade is required', async () => {
    let tree: TestInstance | null = null
    await TestRenderer.act(() => {
      tree = renderBlocker()
    })
    expect(tree!.root.findAll(() => true).length).toBeGreaterThanOrEqual(0)
    expect(findPressables(tree!.root)).toHaveLength(0)
  })

  it('renders the blocker title and CTA when an upgrade is required', async () => {
    markUpgradeRequired(null)
    let tree: TestInstance | null = null
    await TestRenderer.act(() => {
      tree = renderBlocker()
    })

    const texts = tree!.root.findAll(
      (node) =>
        node.type === 'Text' &&
        typeof node.props.children === 'string',
    )
    const rendered = texts.map((node) => node.props.children as string)
    expect(rendered).toContain('forceUpdate.title')
    expect(rendered).toContain('forceUpdate.cta')
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    const windows = tree!.root.findAll((node) => node.type === 'Modal' && node.props.visible === true)
    expect(windows).toHaveLength(1)
    expect(windows[0]!.props).toMatchObject({ transparent: true, statusBarTranslucent: true, navigationBarTranslucent: true })
    expect(tree!.root.findAll((node) => node.type === 'View' && node.props.role === 'dialog' && node.props.accessibilityLabel === 'forceUpdate.title')).toHaveLength(1)
    await TestRenderer.act(() => (windows[0]!.props.onRequestClose as () => void)())
    expect(useVersionGateStore.getState().upgradeRequired).toBe(true)
    expect(windows[0]!.props.visible).toBe(true)
  })

  it('opens only the configured App Store listing on iPhone and iPad', async () => {
    Object.assign(Platform, { OS: 'ios' })
    vi.stubEnv('ORBIT_IOS_APP_STORE_ID', '1234567890')
    Constants.expoConfig = require('../../app.config.js')()
    markUpgradeRequired(null)
    let tree: TestInstance | null = null
    await TestRenderer.act(() => { tree = renderBlocker() })
    const [pressable] = findPressables(tree!.root)
    await TestRenderer.act(() => { pressable!.props.onPress?.() })

    expect(openUrlMock.mock.calls).toEqual([['https://apps.apple.com/app/id1234567890']])
  })

  it.each(['missing', 'rejected'])('offers retry when the App Store URL is %s', async (failure) => {
    Object.assign(Platform, { OS: 'ios' })
    vi.stubEnv('ORBIT_IOS_APP_STORE_ID', failure === 'missing' ? '' : '1234567890')
    Constants.expoConfig = require('../../app.config.js')()
    openUrlMock.mockRejectedValueOnce(new Error('Cannot open the URL'))
    markUpgradeRequired(null)
    let tree: TestInstance | null = null
    await TestRenderer.act(() => { tree = renderBlocker() })
    const [pressable] = findPressables(tree!.root)
    await TestRenderer.act(() => { pressable!.props.onPress?.() })

    expect(tree!.root.findAll((node) => node.type === 'Text' && node.props.accessibilityRole === 'alert')
      .map((node) => node.props.children)).toEqual(['forceUpdate.storeFailure'])
    expect(openUrlMock.mock.calls).toEqual(failure === 'missing' ? [] : [['https://apps.apple.com/app/id1234567890']])
  })

  it.each([false, true])('opens the Play listing on Android with web fallback %s', async (webFallback) => {
    markUpgradeRequired(null)
    if (webFallback) openUrlMock.mockRejectedValueOnce(new Error('No market handler'))
    let tree: TestInstance | null = null
    await TestRenderer.act(() => {
      tree = renderBlocker()
    })

    const [pressable] = findPressables(tree!.root)
    expect(pressable).toBeDefined()
    await TestRenderer.act(() => {
      pressable!.props.onPress?.()
    })

    expect(openUrlMock).toHaveBeenNthCalledWith(1, 'market://details?id=org.useorbit.app')
    if (webFallback) {
      expect(openUrlMock).toHaveBeenNthCalledWith(2, 'https://play.google.com/store/apps/details?id=org.useorbit.app')
    }
    expect(openUrlMock).toHaveBeenCalledTimes(webFallback ? 2 : 1)
  })
  it.each([false, true])('opens only the staging listing with web fallback %s', async (webFallback) => {
    vi.stubEnv('ORBIT_APP_VARIANT', 'staging')
    Constants.expoConfig = require('../../app.config.js')()
    markUpgradeRequired(null)
    if (webFallback) openUrlMock.mockRejectedValueOnce(new Error('No market handler'))
    let tree: TestInstance | null = null
    await TestRenderer.act(() => { tree = renderBlocker() })
    const [pressable] = findPressables(tree!.root)
    await TestRenderer.act(() => { pressable!.props.onPress?.() })
    expect(openUrlMock).toHaveBeenCalledWith('market://details?id=org.useorbit.app.staging')
    if (webFallback) expect(openUrlMock).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=org.useorbit.app.staging')
    expect(openUrlMock).not.toHaveBeenCalledWith('market://details?id=org.useorbit.app')
    expect(openUrlMock).not.toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=org.useorbit.app')
  })

  it('opens the production listing when the runtime manifest is unavailable', async () => {
    Constants.expoConfig = null
    markUpgradeRequired(null)
    let tree: TestInstance | null = null
    await TestRenderer.act(() => { tree = renderBlocker() })
    const [pressable] = findPressables(tree!.root)
    await TestRenderer.act(() => { pressable!.props.onPress?.() })
    expect(openUrlMock).toHaveBeenCalledWith('market://details?id=org.useorbit.app')
  })

})
