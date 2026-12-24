import React from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import SearchScreen from '@/app/search'
import { Shell412 } from '@/components/shell/shell-412'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __emitKeyboardEvent, __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'

const search = vi.hoisted(() => ({ habits: 0 }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-native-safe-area-context', async (original) => ({
  ...await original<typeof import('react-native-safe-area-context')>(),
  SafeAreaView: (await import('react-native')).View,
  useSafeAreaInsets: () => ({ top: 24, bottom: 24, left: 0, right: 0 }),
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => '/search' }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'UTC' } }) }))
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/hooks/use-habit-logging', () => ({ useLogHabit: () => ({ mutate: vi.fn(), isPending: false }), useSkipHabit: () => ({ mutate: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-habit-queries', () => ({ useSearchHabits: () => {
  const habits = Array.from({ length: search.habits }, (_, index) => createMockHabit({ id: `habit-${index}`, title: `Habit ${index}` }))
  return { data: { topLevelHabits: habits, habitsById: new Map(habits.map((habit) => [habit.id, habit])), childrenByParent: new Map(), totalCount: habits.length, totalPages: 1, currentPage: 1 }, isPending: false, isFetching: false, isSuccess: true, isError: false, refetch: vi.fn() }
} }))

type Tree = { toJSON: () => never; unmount: () => void; root: { findAll: (predicate: (node: { type: unknown; props: Record<string, unknown> }) => boolean) => { props: Record<string, unknown> }[] } }
let tree: Tree | null = null
const SCREENS = [
  { name: '360 x 640', width: 360, height: 640, keyboard: 280 },
  { name: '412 x 915', width: 412, height: 915, keyboard: 320 },
]
const INSET = { top: 24, bottom: 24 }

async function mount({ width, height, keyboard }: (typeof SCREENS)[number], fontScale: number, typed: string) {
  __setWindowDimensions({ width, height: height - keyboard, scale: 1, fontScale })
  if (keyboard > 0) void act(() => __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: height - keyboard } }))
  await act(() => { tree = create(<View style={{ width, height: height - keyboard }}><Shell412 safeAreaTop={false} notice={<></>} tabBar={<View testID="tab-bar" style={{ height: 0 }} />}>
    <SearchScreen />
  </Shell412></View>) as unknown as Tree })
  if (typed) {
    const field = tree!.root.findAll((node) => String(node.type) === 'TextInput')[0]!
    await act(() => { (field.props.onChangeText as (value: string) => void)(typed) })
    await act(() => { vi.advanceTimersByTime(300) })
  }
  return tree!
}

function problems(current: Tree, screen: (typeof SCREENS)[number], keyboard: boolean) {
  const controls = controlBoxes(current.toJSON(), screen.width).filter((control) => control.clips.length === 0)
  return { names: controls.map((control) => control.name), found: controlProblems(controls, { width: screen.width, top: INSET.top, bottom: screen.height - (keyboard ? screen.keyboard : INSET.bottom) }) }
}

afterEach(async () => {
  if (tree) await act(() => tree!.unmount())
  tree = null
  vi.useRealTimers()
  __resetTestHostConfig()
  __setWindowDimensions({ width: 412, height: 892, scale: 1, fontScale: 1 })
})

describe('the search page controls', () => {
  const cases = SCREENS.flatMap((screen) => [1, 2].map((fontScale) => ({ screen, fontScale, name: screen.name })))

  it.each(cases)('keeps the back control and the field in view, 44 points or more and apart, before a query, on $name at text size $fontScale', async ({ screen, fontScale }) => {
    search.habits = 0
    const current = await mount({ ...screen, keyboard: 0 }, fontScale, '')
    const { names, found } = problems(current, screen, false)
    expect(names.length, 'the page has controls').toBeGreaterThanOrEqual(2)
    expect(found, found.join(' | ')).toEqual([])
  })

  it.each(cases)('keeps the field above the keyboard with 12 results running past the page, on $name at text size $fontScale', async ({ screen, fontScale }) => {
    vi.useFakeTimers()
    search.habits = 12
    const current = await mount(screen, fontScale, 'habit')
    const { names, found } = problems(current, screen, true)
    expect(names.length, 'the page has controls').toBeGreaterThanOrEqual(2)
    expect(found, found.join(' | ')).toEqual([])
  })
})
