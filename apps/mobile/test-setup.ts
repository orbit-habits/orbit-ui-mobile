import { createRequire } from 'node:module'
import { afterEach, beforeEach, vi } from 'vitest'
import { resetTestFlags } from '@orbit/shared/test-support/flag-state'
import React from 'react'
import { guardTestNetwork } from '@orbit/shared/test-support/network-guard'

guardTestNetwork()

vi.mock('@/hooks/use-flag', async () => ({ useFlag: (await import('@orbit/shared/test-support/flag-state')).readTestFlag }))

// WHY: the scene draws in a native GL view, which exists only in the app. https://docs.expo.dev/versions/latest/sdk/gl-view/
vi.mock('expo-gl', () => ({ GLView: () => null }))

// WHY: the models are binary files that only the app bundler reads, through the native asset module. https://docs.expo.dev/versions/latest/sdk/asset/
vi.mock('@/components/scene/scene-assets', () => ({ readHabitFile: () => Promise.resolve(null) }))

afterEach(resetTestFlags)

// WHY: react-test-renderer has no automatic unmount, so a tree left mounted keeps its timers and listeners into later tests https://testing-library.com/docs/react-testing-library/api/#cleanup
const testRenderer = createRequire(import.meta.url)('react-test-renderer') as typeof import('react-test-renderer')
const mountedTrees = new Set<import('react-test-renderer').ReactTestRenderer>()
const createTree = testRenderer.create

testRenderer.create = (...args) => {
  const tree = createTree(...args)
  mountedTrees.add(tree)
  return tree
}

afterEach(() => {
  void testRenderer.act(() => {
    for (const tree of mountedTrees) tree.unmount()
  })
  mountedTrees.clear()
})

const requestFrame = (callback: (timestamp: number) => void) => setTimeout(() => callback(performance.now()), 0)
const cancelFrame = (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle)

// WHY: the unmount above runs after the afterEach hooks of a test file, so vi.unstubAllGlobals there must restore a frame API that an effect cleanup can still call https://vitest.dev/api/vi.html#vi-unstuballglobals
Object.assign(globalThis, { requestAnimationFrame: requestFrame, cancelAnimationFrame: cancelFrame })

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', requestFrame)
  vi.stubGlobal('cancelAnimationFrame', cancelFrame)
})

vi.mock('@/components/ui/icons', async (importOriginal) => {
  const icons = await importOriginal<typeof import('@/components/ui/icons')>()
  return Object.fromEntries(
    Object.keys(icons).map((name) => [
      name,
      (props: Record<string, unknown>) => React.createElement(name, props),
    ]),
  )
})

vi.mock('expo-clipboard', () => ({ getStringAsync: vi.fn().mockResolvedValue(''), setStringAsync: vi.fn().mockResolvedValue(true), hasStringAsync: vi.fn().mockResolvedValue(true) }))

vi.mock('@sentry/react-native', () => ({ addBreadcrumb: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn() }))

vi.mock('posthog-react-native', () => ({
  PostHog: class {
    identify = vi.fn()
    reset = vi.fn()
    capture = vi.fn(async () => {})
    screen = vi.fn(async () => {})
    optIn = vi.fn(async () => {})
    optOut = vi.fn(async () => {})
  },
  PostHogProvider: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('expo-secure-store', () => {
  const entries = new Map<string, string>()
  return {
    getItemAsync: (key: string) => Promise.resolve(entries.get(key) ?? null),
    setItemAsync: (key: string, value: string) => { entries.set(key, value); return Promise.resolve() },
    deleteItemAsync: (key: string) => { entries.delete(key); return Promise.resolve() },
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value) },
  }
})

vi.mock('@/lib/sentry', () => ({ captureError: vi.fn() }))
vi.mock('expo-updates', () => ({ isEnabled: false }))

;(globalThis as { __DEV__?: boolean }).__DEV__ = true

vi.mock('react-native', async () => {
  const reactNative = await import('./test-mocks/react-native')
  return reactNative
})

vi.mock('react-native-reanimated', async () => {
  const reanimated = await import('./test-mocks/react-native-reanimated')
  return reanimated
})

vi.mock('react-native-draggable-flatlist', () => {
  function renderComponentProp(component: unknown) {
    if (!component) return null
    if (React.isValidElement(component)) return component
    if (typeof component === 'function') {
      return React.createElement(component as React.ComponentType)
    }
    return null
  }

  function renderDraggableItems(
    data: unknown[],
    renderItem?: (params: {
      item: unknown
      index: number
      drag: () => void
      getIndex: () => number
      isActive: boolean
    }) => React.ReactNode,
  ) {
    return data.map((item, index) =>
      renderItem?.({
        item,
        index,
        drag: () => {},
        getIndex: () => index,
        isActive: false,
      }),
    )
  }

  function DraggableFlatList({
    data = [],
    renderItem,
    ListHeaderComponent,
    ListEmptyComponent,
    ListFooterComponent,
    children,
    ...props
  }: Readonly<{
    data?: unknown[]
    renderItem?: (params: {
      item: unknown
      index: number
      drag: () => void
      getIndex: () => number
      isActive: boolean
    }) => React.ReactNode
    ListHeaderComponent?: React.ReactNode
    ListEmptyComponent?: React.ReactNode
    ListFooterComponent?: React.ReactNode
    children?: React.ReactNode
    [key: string]: unknown
  }>) {
    const renderedItems =
      data.length === 0
        ? [renderComponentProp(ListEmptyComponent)]
        : renderDraggableItems(data, renderItem)

    // WHY: the real library replaces any caller onScroll with its own reanimated handler, so the mock must drop it too or tests would pass against wiring that is dead on device; onScrollOffsetChange stays reachable as the supported API https://github.com/computerjazz/react-native-draggable-flatlist/blob/v4.0.3/src/components/DraggableFlatList.tsx#L396
    const forwardedProps = { ...props }
    delete forwardedProps.onScroll

    return React.createElement(
      'DraggableFlatList',
      forwardedProps,
      React.createElement(
        React.Fragment,
        null,
        renderComponentProp(ListHeaderComponent),
        ...renderedItems,
        renderComponentProp(ListFooterComponent),
        children,
      ),
    )
  }

  function NestableScrollContainer({
    children,
    ...props
  }: Readonly<{ children?: React.ReactNode; [key: string]: unknown }>) {
    return React.createElement('NestableScrollContainer', props, children)
  }

  return {
    __esModule: true,
    default: DraggableFlatList,
    NestableDraggableFlatList: DraggableFlatList,
    NestableScrollContainer,
  }
})

vi.mock('react-i18next', () => ({
  initReactI18next: {
    type: '3rdParty',
    init: () => {},
  },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    i18n: { language: 'en' },
  }),
}))

vi.mock('@/lib/use-app-theme', async () => {
  const { useThemeContext } = await import('@/lib/theme-provider')
  const base = {
    currentScheme: 'purple',
    currentTheme: 'dark',
    savedTheme: 'dark',
    surfaces: { screen: { backgroundColor: '#000' } },
    radius: { sm: 8, md: 12, lg: 16, xl: 20, full: 999 },
    shadows: {
      sm: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.4, shadowRadius: 3 },
      md: { shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.5, shadowRadius: 12 },
      lg: { shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.6, shadowRadius: 40 },
    },
    applyScheme: vi.fn(),
  }
  return { useAppTheme: () => ({ ...base, ...useThemeContext() }) }
})

vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

vi.mock('@/components/ui/date-field', () => ({
  DateField: ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
    React.createElement('TextInput', {
      testID: 'date-picker',
      value,
      onChangeText: onChange,
    }),
}))

if (typeof require !== 'undefined') {
  require.extensions['.png'] = (module: NodeModule) => {
    ;(module as NodeModule & { exports: string }).exports = 'test-asset'
  }
  require.extensions['.jpg'] = (module: NodeModule) => {
    ;(module as NodeModule & { exports: string }).exports = 'test-asset'
  }
  require.extensions['.jpeg'] = (module: NodeModule) => {
    ;(module as NodeModule & { exports: string }).exports = 'test-asset'
  }
  require.extensions['.webp'] = (module: NodeModule) => {
    ;(module as NodeModule & { exports: string }).exports = 'test-asset'
  }
}
