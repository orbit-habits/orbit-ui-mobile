import React from 'react'
import { StyleSheet } from 'react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { __emitKeyboardEvent, __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheetOverlay: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
  TrueSheet: class TrueSheet extends React.Component<{ children?: React.ReactNode; footer?: React.ReactNode }> {
    present = vi.fn().mockResolvedValue(undefined)
    dismiss = vi.fn().mockResolvedValue(undefined)
    render() { return <>{this.props.children}{this.props.footer}</> }
  },
}))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))
vi.mock('@/hooks/use-habits', () => ({
  useUpdateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useHabitDetail: () => ({ data: null, isPending: false, error: null }),
}))

vi.mock('@/hooks/use-update-habit', () => {

return { useUpdateHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitDetail: () => ({ data: null, isPending: false, error: null }),
  useHabits: () => ({ data: undefined, isSuccess: false, isFetching: false, isError: false }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: null }), useHasProAccess: () => true }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-config', async () => {
  const { DEFAULT_CONFIG } = await import('@orbit/shared/types/config')
  return { useConfig: () => ({ config: DEFAULT_CONFIG }) }
})
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn().mockResolvedValue([]) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-push-notifications', () => ({ usePushNotifications: () => ({}) }))

const TestRenderer = require('react-test-renderer')
let tree: ReturnType<typeof TestRenderer.create>

afterEach(() => {
  TestRenderer.act(() => tree?.unmount())
  __resetTestHostConfig()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Edit habit keyboard reachability', () => {
  it.each([
    { width: 360, height: 740, fontScale: 1, keyboardTop: 420 },
    { width: 840, height: 740, fontScale: 2, keyboardTop: 400 },
    { width: 740, height: 412, fontScale: 2, keyboardTop: 290 },
  ])('keeps the checklist add field reachable at $width by $height and font scale $fontScale', async ({ width, height, fontScale, keyboardTop }) => {
    vi.useFakeTimers()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => { callback(0); return 0 })
    __setWindowDimensions({ width, height, fontScale, scale: 1 })
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<QueryClientProvider client={new QueryClient()}>
        <EditHabitModal open onClose={vi.fn()} startStep="optional:checklist" habit={createMockHabit({ checklistItems: [{ text: 'Valor Mortis', isChecked: false }] })} />
      </QueryClientProvider>)
      await Promise.resolve()
    })
    const input = () => tree!.root.findAllByType('TextInput').find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === 'habits.form.checklistPlaceholder')!
    expect(input()).toBeDefined()
    const viewportTop = 64
    const inputHeight = Math.max(54, fontScale * 24 + 24)
    const sentence = () => tree!.root.findAllByType('ScrollView').find((node: { props: { horizontal?: boolean; style?: unknown } }) => !node.props.horizontal && (StyleSheet.flatten(node.props.style as never) as { maxHeight?: number } | undefined)?.maxHeight !== undefined)!
    let page = sentence().parent
    while (page && !(page.type === 'View' && page.props.onLayout)) page = page.parent
    expect(page, 'the page that holds the sentence and its desk').toBeTruthy()
    const pushed: unknown[] = []
    for (let node = input().parent; node; node = node.parent) if (node.type === 'KeyboardAvoidingView') pushed.push(node.props.behavior)
    expect(pushed, 'one ancestor pushes the screen above the keyboard').toContain('padding')
    TestRenderer.act(() => {
      input().props.onFocus({ nativeEvent: { target: 1 } })
      __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: keyboardTop, height: height - keyboardTop, screenX: 0, width }, duration: 0, easing: 'keyboard' })
    })
    await TestRenderer.act(async () => { vi.advanceTimersByTime(80); await Promise.resolve() })
    const pageHeight = keyboardTop - viewportTop
    TestRenderer.act(() => page.props.onLayout({ nativeEvent: { layout: { x: 0, y: viewportTop, width, height: pageHeight } } }))
    const deskRoom = pageHeight - StyleSheet.flatten(sentence().props.style).maxHeight
    expect(deskRoom, 'the desk keeps room for the field and its margins above the keyboard').toBeGreaterThanOrEqual(inputHeight + 2 * 24)
    expect(StyleSheet.flatten(sentence().props.style).maxHeight, 'the sentence keeps a line').toBeGreaterThan(0)
    TestRenderer.act(() => input().props.onChangeText('Another item'))
    expect(input().props.value).toBe('Another item')
  })
})
