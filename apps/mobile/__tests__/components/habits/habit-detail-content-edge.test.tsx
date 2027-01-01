import { isSmallScreen, SCREEN_MARGIN } from '@orbit/shared/theme'
import React from 'react'
import { act, create } from 'react-test-renderer'
import { ScrollView, StyleSheet, View, type ViewStyle } from 'react-native'
import Yoga, { type Node as YogaNode } from 'yoga-layout'
import { describe, expect, it, vi } from 'vitest'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail, makeHabitDetailScopedParent } from '@orbit/shared/test-support/habit-detail-fixtures'
import { HabitDetailScreen } from '@/components/habits/habit-detail-screen'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '../../../test-mocks/react-native'
import { applyBorderWidths } from '@/__tests__/support/yoga-borders'

const state = vi.hoisted(() => ({ loading: false, profileLoading: false }))

vi.mock('@/hooks/use-duplicate-habit', () => ({ useDuplicateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true), getStringAsync: vi.fn().mockResolvedValue('') }))
vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useIsFocused: () => true, useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: state.profileLoading ? undefined : createMockProfile() }) }))
vi.mock('@/hooks/use-habit-queries', () => ({
  useHabitDetail: () => ({ data: makeHabitDetail(), isLoading: state.loading, isError: false }),
  useHabitLogs: () => ({ data: [] }),
  useHabitMetrics: () => ({ data: undefined, isLoading: false, isError: false }),
  useHabits: () => ({ data: { habitsById: new Map([['habit-1', makeHabitDetailScopedParent()]]) }, isLoading: false, isError: false }),
}))

vi.mock('@/hooks/use-habit-logging', () => {

return { useSkipHabit: () => ({ mutateAsync: vi.fn(), isPending: false }), useLogHabit: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})

vi.mock('@/hooks/use-update-checklist', () => {

return { useUpdateChecklist: () => ({ mutateAsync: vi.fn() }) }
})

vi.mock('@/hooks/use-delete-habit', () => {

return { useDeleteHabit: () => ({ mutateAsync: vi.fn() }) }
})
vi.mock('@/hooks/use-app-toast', () => ({ useAppToast: () => ({ showError: vi.fn() }) }))
vi.mock('@/hooks/use-reschedule-suggestion', () => ({ useRescheduleSuggestion: () => ({ suggestion: null }) }))
vi.mock('@/app/(tabs)/use-today-date', () => ({ useCurrentDate: () => '2026-08-28' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark', surfaces: { screen: { backgroundColor: '#111111' } } }) }))
vi.mock('@/components/habits/create-habit-modal', () => ({ CreateHabitModal: () => null }))
vi.mock('@/components/habits/edit-habit-modal', () => ({ EditHabitModal: (_props: React.ComponentProps<typeof import('@/components/habits/edit-habit-modal').EditHabitModal>) => null }))

function applyColumnStyle(node: YogaNode, style: ViewStyle) {
  if (style.width === '100%' || typeof style.width === 'number') node.setWidth(style.width)
  if (typeof style.maxWidth === 'number') node.setMaxWidth(style.maxWidth)
  if (typeof style.flex === 'number') node.setFlex(style.flex)
  if (typeof style.flexGrow === 'number') node.setFlexGrow(style.flexGrow)
  if (typeof style.paddingHorizontal === 'number') node.setPadding(Yoga.EDGE_HORIZONTAL, style.paddingHorizontal)
  if (typeof style.paddingLeft === 'number') node.setPadding(Yoga.EDGE_LEFT, style.paddingLeft)
  if (typeof style.paddingRight === 'number') node.setPadding(Yoga.EDGE_RIGHT, style.paddingRight)
  applyBorderWidths(node, style)
  if (style.alignSelf) node.setAlignSelf({
    auto: Yoga.ALIGN_AUTO, 'flex-start': Yoga.ALIGN_FLEX_START, center: Yoga.ALIGN_CENTER,
    'flex-end': Yoga.ALIGN_FLEX_END, stretch: Yoga.ALIGN_STRETCH, baseline: Yoga.ALIGN_BASELINE,
  }[style.alignSelf])
}

describe('habit detail content edge', () => {
  it.each([320, 412, 480, 840, 1100, 1200, 1352, 1600])('centres the capped body in the FlowShell column at %i', async (width) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    let tree!: ReturnType<typeof create> & { unmount: () => void }
    await act(() => { tree = create(<HabitDetailScreen habitId="habit-1" />) })
    const viewport = Yoga.Node.create()
    const frame = Yoga.Node.create()
    const scroller = Yoga.Node.create()
    const column = Yoga.Node.create()
    const content = Yoga.Node.create()
    try {
      const scrollView = tree.root.findAll((node) => node.type === ScrollView)[0]!
      const body = tree.root.findAll((node) => node.type === View && node.props.testID === 'habit-detail-content')[0]!
      applyColumnStyle(scroller, StyleSheet.flatten(scrollView.props.style as ViewStyle))
      applyColumnStyle(column, StyleSheet.flatten(scrollView.props.contentContainerStyle as ViewStyle))
      applyColumnStyle(content, StyleSheet.flatten(body.props.style as ViewStyle))
      let parent = scrollView.parent
      while (parent) {
        const style: ViewStyle = parent.props.style ?? {}
        if (StyleSheet.flatten(style).maxWidth === 740) break
        parent = parent.parent
      }
      if (width >= 1024) {
        expect(parent).not.toBeNull()
        applyColumnStyle(frame, StyleSheet.flatten(parent!.props.style as ViewStyle))
      } else frame.setWidth('100%')
      viewport.insertChild(frame, 0)
      frame.insertChild(scroller, 0)
      scroller.insertChild(column, 0)
      column.insertChild(content, 0)
      viewport.calculateLayout(width, 915, Yoga.DIRECTION_LTR)
      expect(content.getComputedLeft() + content.getComputedWidth() / 2).toBe(column.getComputedWidth() / 2)
      const padding = StyleSheet.flatten(scrollView.props.contentContainerStyle as ViewStyle)
      const margin = padding.paddingLeft as number
      expect(padding.paddingRight).toBe(margin)
      expect(margin).toBe(isSmallScreen(width, 915) ? SCREEN_MARGIN.small : SCREEN_MARGIN.phone)
      expect(content.getComputedWidth()).toBe(column.getComputedWidth() - 2 * margin)
      expect(frame.getComputedLeft() + scroller.getComputedLeft() + column.getComputedLeft()).toBe((width - column.getComputedWidth()) / 2)
    } finally {
      viewport.freeRecursive()
      await act(() => { tree.unmount() })
      __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
    }
  })
})

it.each([412, 1200, 1600].flatMap((width) => [false, true].map((profileLoading) => ({ width, profileLoading }))))('fills the screen with the waiting shape of the habit page at $width with profile loading $profileLoading', async ({ width, profileLoading }) => {
  __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
  state.profileLoading = profileLoading
  state.loading = true
  let tree!: GeometryTree
  await act(() => { tree = create(<View style={{ flex: 1 }}><HabitDetailScreen habitId="habit-1" /></View>) })
  try {
    const boxes = measureSafeArea(tree.toJSON(), (host) => host.props.testID, { width, height: 915 })
    const page = boxes.get('page-skeleton-habit')!
    expect(page).toBeDefined()
    expect(page.width).toBe(width)
    expect(page.bottom - page.top).toBe(915)
    expect(page.left).toBe(0)
  } finally { state.loading = false; state.profileLoading = false; await act(() => tree.unmount()) }
})
