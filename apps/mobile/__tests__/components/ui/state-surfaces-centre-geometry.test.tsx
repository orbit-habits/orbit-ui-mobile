import React, { type ComponentProps, type ReactElement } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import NotFoundScreen from '@/app/+not-found'
import { ChatEmptyState } from '@/components/chat/chat-empty-state'
import { createStyles as createChatStyles } from '@/components/chat/conversation.styles'
import { Shell412 } from '@/components/shell/shell-412'
import { useShellScrollerClearance } from '@/components/shell/shell-scroller-clearance'
import { ThrottleScreen } from '@/components/throttle-screen'
import { AppErrorScreen } from '@/components/ui/app-error-boundary'
import { ErrorState } from '@/components/ui/error-state'
import { OverlayHost } from '@/components/ui/overlay-host'
import { PillButton } from '@/components/ui/pill-button'
import { createTokensV2 } from '@/lib/theme'
import { useThrottleStore } from '@/stores/throttle-store'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { measureSafeArea, type GeometryHost, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
  SafeAreaView: ({ edges = ['top', 'bottom'], style, ...props }: ComponentProps<typeof View> & { edges?: readonly string[] }) =>
    <View {...props} style={[StyleSheet.flatten(style), { paddingTop: edges.includes('top') ? 24 : 0, paddingBottom: edges.includes('bottom') ? 24 : 0 }]} />,
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => '/' }))

const HEIGHT = 915
const INSET = 24
let tree: GeometryTree
afterEach(async () => {
  await act(() => tree.unmount())
  useThrottleStore.getState().clear()
})

const noop = () => {}
const chatStyles = createChatStyles(createTokensV2('orange', 'dark'))
function DestinationScroller({ children }: Readonly<{ children: ReactElement }>) {
  return <ScrollView testID="destination-scroller" contentContainerStyle={{ flexGrow: 1, paddingBottom: useShellScrollerClearance() }}>{children}</ScrollView>
}
const inShell = (children: ReactElement) => <Shell412 safeAreaTop={false} notice={<></>} tabBar={<View testID="tab-bar" style={{ height: 80 }} />}>{children}</Shell412>

type Free = 'destination' | 'shell' | 'safe-area'

const surfaces: { name: string; free: Free; element: () => ReactElement }[] = [
  { name: 'error', free: 'safe-area', element: () => <AppErrorScreen error={new Error('boom')} retry={noop} standalone /> },
  { name: 'failure', free: 'safe-area', element: () => <AppErrorScreen error={{ status: 500, data: { requestId: 'req-42' } }} retry={noop} standalone /> },
  { name: 'full-surface error', free: 'destination', element: () => inShell(<DestinationScroller><ErrorState fullSurface message="Não foi possível carregar o progresso." action={<PillButton variant="ghost">Tentar de novo</PillButton>} /></DestinationScroller>) },
]

const resting: { name: string; element: () => ReactElement }[] = [
  { name: 'not-found', element: () => <NotFoundScreen /> },
  { name: 'offline', element: () => inShell(<ChatEmptyState title="Orbit is resting" line="No connection" ways={<PillButton variant="ghost">Ver ideias</PillButton>} />) },
  { name: 'throttle', element: () => { useThrottleStore.getState().show(429, { retryAfterUtc: new Date(Date.now() + 60_000).toISOString() }); return <OverlayHost><ThrottleScreen /></OverlayHost> } },
]

function blockParts(root: GeometryHost): GeometryHost[] {
  const hosts: GeometryHost[] = []
  const walk = (host: GeometryHost) => { hosts.push(host); for (const child of host.children ?? []) if (typeof child !== 'string') walk(child) }
  walk(root)
  const owner = hosts.find(host => host.props.testID === 'empty-state' || host.props.testID === 'error-state')
  if (owner) return [owner]
  const surface = hosts.find(host => host.type === 'ScrollView' && (host.children ?? []).some(child => typeof child !== 'string' && child.props.testID === 'orbit-mascot'))!
  return (surface.children ?? []).filter((child): child is GeometryHost => typeof child !== 'string')
}

const cases = surfaces.flatMap(surface => [320, 360, 384, 412].map(width => ({ ...surface, width })))

async function measureBlock(element: ReactElement, width: number) {
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  await act(() => { tree = create(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>) })
  const roots = tree.toJSON() as GeometryHost | GeometryHost[]
  const root = Array.isArray(roots) ? roots.find(host => host.type === 'Modal')! : roots
  const parts = new Map(blockParts(root).map((host, index) => [host, `part-${index}`]))
  const boxes = measureSafeArea(root, host => parts.get(host) ?? host.props.testID, { width, height: HEIGHT })
  const blocks = [...parts.values()].map(key => boxes.get(key)!)
  return { boxes, block: { top: Math.min(...blocks.map(box => box.top)), bottom: Math.max(...blocks.map(box => box.bottom)) } }
}

it.each(cases)('centres the $name block within 1px of its free area at $width px', async ({ free, element, width }) => {
  const { boxes, block } = await measureBlock(element(), width)
  const area = free === 'safe-area' ? { top: INSET, bottom: HEIGHT - INSET }
    : { top: boxes.get(free === 'shell' ? 'shell-scroller' : 'destination-scroller')!.top, bottom: boxes.get('tab-bar')!.top }
  expect(area.bottom - area.top).toBeGreaterThan(block.bottom - block.top)
  expect(Math.abs((block.top + block.bottom) / 2 - (area.top + area.bottom) / 2), JSON.stringify({ area, block })).toBeLessThanOrEqual(1)
})

it.each(resting.flatMap(surface => [320, 360].flatMap(width => [1, 2].map(fontScale => ({ ...surface, width, fontScale })))))(
  'keeps every control of the $name block visible, 44 points and inside the margin at $width px and text scale $fontScale', async ({ element, width, fontScale }) => {
    __setWindowDimensions({ width, height: width === 320 ? 568 : 640, scale: 1, fontScale })
    await act(() => { tree = create(<QueryClientProvider client={new QueryClient()}>{element()}</QueryClientProvider>) })
    const roots = tree.toJSON() as GeometryHost | GeometryHost[]
    const root = Array.isArray(roots) ? roots.find(host => host.type === 'Modal') ?? roots[0]! : roots
    const boxes = controlBoxes(root, width, { fontScale })
    expect(boxes.length).toBeGreaterThanOrEqual(1)
    expect(controlProblems(boxes, { width, top: 0, bottom: Number.MAX_SAFE_INTEGER }).join('; ')).toBe('')
  })
