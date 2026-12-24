import React from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Shell412 } from '@/components/shell/shell-412'
import { useShellComposerSlot } from '@/components/shell/shell-composer-slot'
import { useUIStore } from '@/stores/ui-store'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'

vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }) }))

const HEIGHT = 915
let tree: GeometryTree
beforeEach(() => { useUIStore.setState(useUIStore.getInitialState()) })
afterEach(async () => { await act(() => tree.unmount()) })

function measure(width: number) { return measureSafeArea(tree.toJSON(), node => node.props.testID, { width, height: HEIGHT }) }
function SelectionTray({ active }: Readonly<{ active: boolean }>) {
  useShellComposerSlot(active, <View testID="selection-tray" style={{ height: 72 }} />)
  return <View style={{ flex: 1 }} />
}
async function mountShell(width: number, notice?: React.ReactNode, selecting = false) {
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  await act(() => { tree = create(<Shell412 notice={notice}
    tabBar={<View style={{ height: 80 }} />}><SelectionTray active={selecting} /></Shell412>) })
}
function EmptyNotice() { return null }

it.each([412, 840])('runs the resting Hoje list down to the tab bar at %ipx', async width => {
  await mountShell(width, <><EmptyNotice /><EmptyNotice /></>)
  const boxes = measure(width)
  expect(boxes.get('shell-scroller')!.bottom).toBe(boxes.get('shell-tab-bar')!.top)
  expect(boxes.get('shell-bottom')!.top).toBe(boxes.get('shell-tab-bar')!.top)
})

it('pins the selection tray above the tab bar and ends the list at the tray', async () => {
  await mountShell(412, <EmptyNotice />, true)
  const boxes = measure(412)
  expect(boxes.get('selection-tray')!.bottom).toBeLessThanOrEqual(boxes.get('shell-tab-bar')!.top)
  expect(boxes.get('selection-tray')!.bottom - boxes.get('selection-tray')!.top).toBe(72)
  expect(boxes.get('shell-scroller')!.bottom).toBe(boxes.get('shell-bottom')!.top)
  expect(boxes.get('shell-scroller')!.bottom).toBeLessThanOrEqual(boxes.get('selection-tray')!.top)
})

it('paints the floor under the bar with the paper of the tray only while a tray stands over the bar', async () => {
  await mountShell(412, <EmptyNotice />)
  expect(tree.root.findAll(node => node.props.testID === 'shell-desk-floor')).toHaveLength(0)
  await act(() => { tree.unmount() })
  await mountShell(412, <EmptyNotice />, true)
  expect(tree.root.findAll(node => node.props.testID === 'shell-desk-floor').length).toBeGreaterThan(0)
})
