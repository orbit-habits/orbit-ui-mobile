import React from 'react'
import { StyleSheet } from 'react-native'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import AboutScreen from '@/app/about'
import { ShellScrollerClearanceContext } from '@/components/shell/shell-scroller-clearance'
import { SIZES } from '@/components/kit/sizes'
import en from '@orbit/shared/i18n/en.json'

const TestRenderer = require('react-test-renderer')

type TestNode = {
  type: unknown
  props: Record<string, unknown>
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

const mocks = vi.hoisted((): {
  nativeVersion: string | null
  configVersion: string | undefined
  email: string
  isAuthenticated: boolean
  push: ReturnType<typeof vi.fn>
  useProfile: ReturnType<typeof vi.fn>
} => ({
  nativeVersion: '1.0.0',
  configVersion: '1.0.0',
  email: 'profile-account-with-a-long-address@example.com',
  isAuthenticated: true,
  push: vi.fn(),
  useProfile: vi.fn(() => ({ profile: { email: 'profile-account-with-a-long-address@example.com' } })),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key.split('.').reduce<unknown>(
    (value, part) => (value as Record<string, unknown>)[part],
    en,
  ) as string }),
}))

vi.mock('expo-application', () => ({ get nativeApplicationVersion() { return mocks.nativeVersion } }))
vi.mock('expo-constants', () => ({ default: { get expoConfig() { return { version: mocks.configVersion } } } }))

vi.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRouter: () => ({ push: mocks.push }),
}))

vi.mock('@/hooks/use-go-back-or-fallback', () => ({
  useGoBackOrFallback: () => vi.fn(),
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (state: { isAuthenticated: boolean }) => boolean) =>
    selector({ isAuthenticated: mocks.isAuthenticated }),
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: mocks.useProfile,
}))

vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: (props: React.PropsWithChildren<{ edges?: readonly string[] }>) =>
    React.createElement('SafeAreaView', props, props.children),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))
vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ open, title, children }: { open: boolean; title: string; children: React.ReactNode }) =>
    open ? React.createElement('View', { testID: 'guide-sheet' }, React.createElement('Text', null, title), children) : null,
}))

function textContent(node: TestNode): string {
  return node.findAll((child) => typeof child.props.children === 'string')
    .map((child) => child.props.children)
    .join(' ')
}

function render(element: React.ReactElement = <AboutScreen />) {
  let tree!: { root: TestNode; unmount: () => void }
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree
}

function destinations(tree: { root: TestNode }) {
  return tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button')
}

describe('AboutScreen', () => {
  beforeEach(() => {
    mocks.push.mockClear()
    mocks.useProfile.mockClear()
    mocks.email = 'profile-account-with-a-long-address@example.com'
    mocks.useProfile.mockImplementation(() => ({ profile: { email: mocks.email } }))
    mocks.isAuthenticated = true
    mocks.nativeVersion = '1.0.0'
    mocks.configVersion = '1.0.0'
  })

  it('shows the Orbit title, its tagline, the version and the account e-mail', () => {
    const tree = render()
    const text = textContent(tree.root)
    expect(text).toContain(en.about.tagline)
    expect(text).toContain(en.about.versionLabel)
    expect(text).toContain('1.0.0')
    expect(text).toContain(en.about.accountLabel)
    expect(text).toContain(mocks.email)
    expect(tree.root.findAll((node) => node.props.testID === 'about-credit')).toHaveLength(0)
  })

  it('lists the four destinations in their order as buttons named by their title', () => {
    const tree = render()
    expect(destinations(tree).map((node) => node.props.accessibilityLabel).slice(1)).toEqual([en.about.featureGuide, en.about.support, en.about.terms, en.about.privacy])
  })

  it.each([
    [en.about.support, '/support'],
    [en.about.terms, '/terms'],
    [en.about.privacy, '/privacy'],
  ])('opens %s at %s', (label, route) => {
    const tree = render()
    TestRenderer.act(() => { (destinations(tree).find((node) => node.props.accessibilityLabel === label)!.props.onPress as () => void)() })
    expect(mocks.push).toHaveBeenCalledWith(route)
  })

  it('opens the Orbit guide in place, with no route change', () => {
    const tree = render()
    TestRenderer.act(() => { (destinations(tree).find((node) => node.props.accessibilityLabel === en.about.featureGuide)!.props.onPress as () => void)() })
    expect(mocks.push).not.toHaveBeenCalled()
    expect(destinations(tree).map((node) => node.props.accessibilityLabel)).not.toContain(en.about.support)
  })

  it('shows the installed APK version the API header sends, not the bundled config version', () => {
    mocks.nativeVersion = '1.3.39'
    mocks.configVersion = '1.1.4'
    const tree = render()
    expect(textContent(tree.root)).toContain('1.3.39')
    expect(textContent(tree.root)).not.toContain('1.1.4')
  })

  it('renders no version row when no version resolves', () => {
    mocks.nativeVersion = null
    mocks.configVersion = undefined
    const tree = render()
    expect(textContent(tree.root)).not.toContain(en.about.versionLabel)
  })

  it('hides the account row and skips the profile hook while signed out', () => {
    mocks.isAuthenticated = false
    const tree = render()
    expect(textContent(tree.root)).not.toContain(mocks.email)
    expect(textContent(tree.root)).not.toContain(en.about.accountLabel)
    expect(mocks.useProfile).not.toHaveBeenCalled()
  })

  it.each([
    [0, SIZES.scroll.bottom],
    [96, 96],
  ] as const)('ends clear of the pinned chrome at shell clearance %i', (clearance, paddingBottom) => {
    const tree = render(<ShellScrollerClearanceContext.Provider value={clearance}><AboutScreen /></ShellScrollerClearanceContext.Provider>)
    const scroll = tree.root.findAll((node) => node.props.contentContainerStyle !== undefined)[0]!
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle)).toMatchObject({ paddingBottom })
  })
})
