import React from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap } from '@orbit/shared/__tests__/factories'
import { plainTitle } from '@orbit/shared/utils'
import { splitTitle } from '@orbit/shared/utils/split-title'
import WrappedScreen from '@/app/wrapped'
import { testI18n } from '@/__tests__/support/i18n'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'

interface WrappedRead { recap: unknown; slides: unknown[]; isEmpty: boolean; isLoading: boolean; isError: boolean }

const mocks = vi.hoisted(() => {
  const params: Record<string, string> = {}
  const wrapped: WrappedRead = { recap: null, slides: [], isEmpty: false, isLoading: false, isError: false }
  return { params, wrapped, useWrapped: vi.fn(), refetch: vi.fn(() => Promise.resolve()) }
})

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('expo-router', async (original) => ({ ...await original<typeof import('expo-router')>(), useRootNavigationState: () => undefined, useLocalSearchParams: () => mocks.params }))
vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/hooks/use-go-back-or-fallback', () => ({ useGoBackOrFallback: () => vi.fn() }))
vi.mock('@/hooks/use-wrapped', () => ({
  useWrapped: (...args: unknown[]) => {
    mocks.useWrapped(...args)
    return { ...mocks.wrapped, refetch: mocks.refetch }
  },
}))
vi.mock('@/components/wrapped/wrapped-player', () => ({
  WrappedPlayer: (props: Record<string, unknown>) => React.createElement('WrappedPlayer', props),
}))

const HEIGHT = 915
const WIDTHS = [320, 360, 384, 412] as const
let tree: GeometryTree

async function mount(width = 360) {
  await testI18n.changeLanguage('pt-BR')
  __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
  await act(() => { tree = create(<WrappedScreen />) })
}

const hosts = () => tree.root.findAll((node) => typeof node.type === 'string')
const headings = () => hosts().filter((node) => node.props.accessibilityRole === 'header').map((node) => node.props.accessibilityLabel as string)
const radios = () => hosts().filter((node) => node.props.accessibilityRole === 'radio')
const textOf = (node: ReturnType<typeof hosts>[number]) => node.findAll((child) => String(child.type) === 'Text').flatMap((child) => [child.props.children].flat()).join('')
const primaryWays = () => hosts().filter((node) => node.props.testID === 'button-primary-sm' && typeof node.props.onPress === 'function').map(textOf)
const named = (name: string) => hosts().filter((node) => node.props.accessibilityLabel === name && typeof node.props.onPress === 'function')
type HitSlop = number | { top?: number; bottom?: number }
const verticalSlop = (slop: HitSlop | undefined) => typeof slop === 'object' ? (slop.top ?? 0) + (slop.bottom ?? 0) : (slop ?? 0) * 2
function targets(width: number) {
  const slops: number[] = []
  const boxes = measureSafeArea(tree.toJSON(), (host) => {
    if (host.props.accessibilityRole !== 'button' && host.props.accessibilityRole !== 'radio') return undefined
    slops.push(verticalSlop((host.props as { hitSlop?: HitSlop }).hitSlop))
    return `target-${slops.length - 1}`
  }, { width, height: HEIGHT })
  return [...boxes.values()].map((box, index) => box.bottom - box.top + slops[index]!)
}

const pressNamed = async (name: string) => {
  const target = hosts().find((node) => typeof node.props.onPress === 'function'
    && (node.props.accessibilityLabel === name || node.findAll((child) => String(child.type) === 'Text' && child.props.children === name).length > 0))!
  await act(() => { (target.props.onPress as () => void)() })
}

beforeEach(() => {
  mocks.params = {}
  mocks.useWrapped.mockClear()
  mocks.refetch.mockClear()
  mocks.wrapped = { recap: createMockRecap(), slides: [{ id: 'intro' }], isEmpty: false, isLoading: false, isError: false }
})

afterEach(async () => {
  await act(() => tree.unmount())
})

describe('the guided Wrapped screen on Android', () => {
  const COVER_READS = {
    ready: { recap: createMockRecap(), slides: [{ id: 'intro' }], isEmpty: false, isLoading: false, isError: false },
    loading: { recap: null, slides: [], isEmpty: false, isLoading: true, isError: false },
    empty: { recap: createMockRecap(), slides: [], isEmpty: true, isLoading: false, isError: false },
    failed: { recap: null, slides: [], isEmpty: false, isLoading: false, isError: true },
  } satisfies Record<string, WrappedRead>

  it.each((['ready', 'loading', 'empty', 'failed'] as const).flatMap((state) => WIDTHS.map((width) => ({ state, width }))))(
    'gives the $state cover its own words and ways at $width px', async ({ state, width }) => {
      mocks.wrapped = COVER_READS[state]
      await mount(width)

      const loading = hosts().filter((node) => (node.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true && node.props.accessibilityLabel === ptBR.wrapped.loading)
      expect(loading).toHaveLength(state === 'loading' ? 1 : 0)
      expect(headings()).toHaveLength(state === 'loading' ? 0 : 1)
      expect(radios().map((node) => (node.props.accessibilityState as { checked: boolean }).checked)).toEqual(state === 'ready' || state === 'empty' ? [false, true, false].map((_, index) => index === 0) : [])
      expect(primaryWays(), 'the one orange way of each cover').toEqual(state === 'ready' ? [ptBR.wrapped.start] : state === 'failed' ? [ptBR.wrapped.retry] : [])
      for (const height of targets(width)) expect(height).toBeGreaterThanOrEqual(44)
    })

  it('loads the recap of the closed month from the route query, as the current screen does', async () => {
    mocks.params = { period: 'month', year: '2026', month: '10' }
    await mount()

    expect(mocks.useWrapped).toHaveBeenLastCalledWith('month', { active: false, closedMonth: { year: 2026, month: 10 } })
    expect(headings()).toEqual([plainTitle(splitTitle(ptBR.wrapped.coverTitles.month.replace(/\.$/, '')))])
  })

  it('reads the recap again on retry after an error', async () => {
    mocks.wrapped = { recap: null, slides: [], isEmpty: false, isLoading: false, isError: true }
    await mount()

    expect(headings()).toEqual([plainTitle(splitTitle(ptBR.wrapped.failTitle))])
    await pressNamed(ptBR.wrapped.retry)
    expect(mocks.refetch).toHaveBeenCalledTimes(1)
  })

  it('opens the player from the start action and reads another period from a quick option', async () => {
    await mount()

    await pressNamed(ptBR.wrapped.periods.year)
    expect(mocks.useWrapped).toHaveBeenLastCalledWith('year', { active: false, closedMonth: undefined })
    await pressNamed(ptBR.wrapped.start)
    expect(hosts().some((node) => String(node.type) === 'WrappedPlayer')).toBe(true)
  })
})
