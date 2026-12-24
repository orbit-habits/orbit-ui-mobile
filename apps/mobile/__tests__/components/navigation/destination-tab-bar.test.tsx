import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { useUIStore } from '@/stores/ui-store'
import { createTokensV2 } from '@/lib/theme'
import { press, renderNavigation } from '../ui/navigation-render'
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), setParams: vi.fn(), dismissAll: vi.fn(async () => {}) }))
vi.mock('expo-router', () => ({ useRouter: () => ({ navigate: mocks.navigate, setParams: mocks.setParams }) }))
vi.mock('@/components/ui/sheet', async () => ({
  ...await import('@/__tests__/support/sheet-double'),
  dismissAllSheets: mocks.dismissAll,
}))

describe('DestinationTabBar', () => {
  it('keeps Today selected on the pushed inbox', () => {
    const tree = renderNavigation(<DestinationTabBar pathname="/notifications" />)
    const tabs = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    expect(tabs).toHaveLength(4)
    expect(tabs.find((node) => node.props.accessibilityState?.selected)?.props.accessibilityLabel).toBe('nav.today')
    tree.unmount()
  })
  it.each(['/nao-existe', '/calendar/bad'])('leaves every destination unselected on the not-found screen at %s', (pathname) => {
    const tree = renderNavigation(<DestinationTabBar pathname={pathname} notFound />)
    const tabs = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    expect(tabs).toHaveLength(4)
    expect(tabs.every((tab) => tab.props.accessibilityState?.selected === false)).toBe(true)
    tree.unmount()
  })
  beforeEach(() => { mocks.navigate.mockClear() })
  it('keeps all four translated destinations reachable through the router', () => {
    const tree = renderNavigation(<DestinationTabBar pathname="/calendar" />)
    const tabs = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab')
    expect(tabs.map((node) => node.props.accessibilityLabel)).toEqual(['nav.today', 'nav.calendar', 'nav.progress', 'nav.profile'])
    expect(tabs.filter((node) => node.props.accessibilityState?.selected)).toEqual([tabs[1]])
    for (const tab of tabs.filter((tab) => !tab.props.accessibilityState?.selected)) press(tab)
    expect(mocks.navigate.mock.calls).toEqual([['/(tabs)'], ['/progress'], ['/profile']])
    tree.unmount()
  })

  it('keeps the previous destination on Search and defaults to Today', () => {
    useUIStore.getState().setLastDestination('calendario')
    const fromCalendar = renderNavigation(<DestinationTabBar pathname="/search" />)
    const calendar = fromCalendar.hosts().find((node) => node.props.accessibilityLabel === 'nav.calendar')
    expect(calendar?.props.accessibilityState?.selected).toBe(true)
    fromCalendar.unmount()
    useUIStore.getState().setLastDestination('hoje')
    const direct = renderNavigation(<DestinationTabBar pathname="/search" />)
    const today = direct.hosts().find((node) => node.props.accessibilityLabel === 'nav.today')
    expect(today?.props.accessibilityState?.selected).toBe(true)
    direct.unmount()
  })
})

it.each([
  ['/', 'nav.today'], ['/calendar', 'nav.calendar'],
  ['/progress', 'nav.progress'], ['/profile', 'nav.profile'],
])('draws four icons on %s, the current one in the main ink and the rest quiet', (pathname, current) => {
  const tokens = createTokensV2('orange', 'dark')
  const tree = renderNavigation(<DestinationTabBar pathname={pathname} />)
  const colors = tree.hosts().filter((node) => node.props.accessibilityRole === 'tab').map((tab) => {
    const glyph = tab.findAll((node) => typeof node.type === 'string' && (node.props as { color?: string }).color !== undefined)
    expect(glyph).toHaveLength(1)
    return [tab.props.accessibilityLabel, (glyph[0]!.props as { color?: string }).color]
  })
  expect(colors).toEqual(['nav.today', 'nav.calendar', 'nav.progress', 'nav.profile'].map((name) => [name, name === current ? tokens.fg1 : tokens.fg3]))
  tree.unmount()
})

it.each(['/', '/calendar', '/progress', '/profile'])('reselects the active root without navigation at %s', (pathname) => {
  mocks.navigate.mockClear()
  const tree = renderNavigation(<DestinationTabBar pathname={pathname} />)
  const active = tree.hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityState?.selected)!
  press(active)
  expect(mocks.navigate).not.toHaveBeenCalled()
  tree.unmount()
})

it.each([
  ['nav.today', '/(tabs)'], ['nav.calendar', '/calendar'],
  ['nav.progress', '/progress'], ['nav.profile', '/profile'],
])('closes Astra before navigating through %s', (label, route) => {
  mocks.navigate.mockClear()
  useUIStore.getState().setAstraConversationOpen(true)
  const tree = renderNavigation(<DestinationTabBar pathname="/notifications" />)
  try {
    const tab = tree.hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === label)!
    press(tab)
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
    expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith(route)
  } finally { tree.unmount() }
})

it('closes Astra when reselecting the current destination', () => {
  useUIStore.getState().setAstraConversationOpen(true)
  const tree = renderNavigation(<DestinationTabBar pathname="/" />)
  try {
    press(tree.hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityState?.selected)!)
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  } finally { tree.unmount() }
})

it.each(['/', '/calendar'])('finishes native sheet dismissal before resetting Hoje from %s', async (pathname) => {
  const renderer = require('react-test-renderer') as typeof import('react-test-renderer')
  let finishDismissal!: () => void
  const dismissal = new Promise<void>((resolve) => { finishDismissal = resolve })
  mocks.dismissAll.mockReturnValueOnce(dismissal)
  mocks.navigate.mockClear()
  mocks.setParams.mockClear()
  useUIStore.setState({ activeView: 'all', openOverlayIds: ['sheet:today-menu'] })
  const version = useUIStore.getState().todayResetVersion
  const tree = renderNavigation(<DestinationTabBar pathname={pathname} />)
  try {
    press(tree.hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === 'nav.today')!)
    expect(useUIStore.getState().todayResetVersion).toBe(version)
    expect(useUIStore.getState().activeView).toBe('all')
    expect(mocks.navigate).not.toHaveBeenCalled()
    expect(mocks.setParams).not.toHaveBeenCalled()
    await renderer.act(async () => { finishDismissal(); await dismissal })
    expect(useUIStore.getState().todayResetVersion).toBe(version + 1)
    expect(useUIStore.getState().activeView).toBe('today')
    if (pathname === '/') expect(mocks.setParams).toHaveBeenCalledExactlyOnceWith({ date: undefined })
    else expect(mocks.navigate).toHaveBeenCalledExactlyOnceWith('/(tabs)')
  } finally { tree.unmount(); useUIStore.setState({ openOverlayIds: [] }) }
})


it.each(['all', 'general'] as const)('resets the saved %s view when returning to Hoje', (view) => {
  useUIStore.getState().setActiveView(view)
  const tree = renderNavigation(<DestinationTabBar pathname="/calendar" />)
  try {
    press(tree.hosts().find((node) => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === 'nav.today')!)
    expect(useUIStore.getState().activeView).toBe('today')
  } finally { tree.unmount() }
})
