import { Profiler, type ReactElement } from 'react'
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native'
import { AccessibilityInfo as TestAccessibilityInfo } from '@/test-mocks/react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { describe, expect, it, vi } from 'vitest'
import { profileKeys } from '@orbit/shared/query'
import { createMockCalendarSyncEvent, createMockProfile } from '@orbit/shared/__tests__/factories'
import { controlStyle } from '@/__tests__/support/press-feedback'
import { createStyles } from '@/components/calendar-sync/calendar-import-styles'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'
import { createTokensV2, tintFromPrimary } from '@/lib/theme'

const tokens = createTokensV2('orange', 'dark')
const translate = ((key: string) => key) as TFunction

function withProviders(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(profileKeys.detail(), createMockProfile())
  return <QueryClientProvider client={client}>{element}</QueryClientProvider>
}

function viewStyle(tree: ReactTestRenderer, testID: string) {
  const view = tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === testID)[0]!
  return StyleSheet.flatten(view.props.style as StyleProp<ViewStyle>)
}

describe('calendar sync event row press timing', () => {
  it('renders nothing on press in and press out of the row body, dismiss and disclosure controls', async () => {
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => {
      tree = create(withProviders(
        <Profiler id="calendar-sync-row" onRender={() => { renders += 1 }}>
          <CalendarSyncEventRow
            event={createMockCalendarSyncEvent()}
            weekStartDay={1}
            selected
            isReviewMode
            suggestionId="suggestion-1"
            dismissPending={false}
            styles={createStyles()}
            tokens={tokens}
            t={translate}
            onToggle={vi.fn()}
            onDismiss={vi.fn()}
          />
        </Profiler>,
      ))
    })
    const before = renders
    const hosts = tree.root.findAll((node) => String(node.type) === 'Pressable')
    expect(hosts).toHaveLength(3)
    const [body, dismiss, disclosure] = hosts
    expect(viewStyle(tree, 'calendar-event-feedback').backgroundColor).toBe('transparent')
    expect(viewStyle(tree, 'calendar-event-fill').backgroundColor).toBe(tintFromPrimary(tokens, 0.06))

    await act(() => (body!.props.onPressIn as () => void)())
    expect(viewStyle(tree, 'calendar-event-feedback').backgroundColor).toBe(tokens.bgHover)
    expect(viewStyle(tree, 'calendar-event-fill').backgroundColor).toBe('transparent')
    await act(() => (body!.props.onPressOut as () => void)())
    expect(viewStyle(tree, 'calendar-event-feedback').backgroundColor).toBe('transparent')
    expect(viewStyle(tree, 'calendar-event-fill').backgroundColor).toBe(tintFromPrimary(tokens, 0.06))

    for (const control of [dismiss!, disclosure!]) {
      await act(() => (control.props.onPressIn as () => void)())
      expect(viewStyle(tree, 'calendar-event-feedback').backgroundColor).toBe('transparent')
      expect(controlStyle(control as never)).toMatchObject({ backgroundColor: tokens.bgHover, transform: [{ scale: 0.96 }] })
      await act(() => (control.props.onPressOut as () => void)())
      expect(controlStyle(control as never)).toMatchObject({ backgroundColor: 'transparent', transform: [{ scale: 1 }] })
    }

    expect(renders - before).toBe(0)
  })

  it('keeps press fills instant without scaling nested controls under reduced motion', async () => {
    const listeners = new Set<(enabled: boolean) => void>()
    const spy = vi.spyOn(TestAccessibilityInfo, 'addEventListener').mockImplementation((_event, listener) => {
      listeners.add(listener)
      return { remove: () => { listeners.delete(listener) } }
    })
    try {
      let tree!: ReactTestRenderer
      await act(() => {
        tree = create(withProviders(
          <CalendarSyncEventRow
            event={createMockCalendarSyncEvent()}
            weekStartDay={1}
            selected={false}
            isReviewMode
            suggestionId="suggestion-1"
            dismissPending={false}
            styles={createStyles()}
            tokens={tokens}
            t={translate}
            onToggle={vi.fn()}
            onDismiss={vi.fn()}
          />,
        ))
      })
      await act(() => { for (const listener of listeners) listener(true) })
      const [, dismiss] = tree.root.findAll((node) => String(node.type) === 'Pressable')
      await act(() => (dismiss!.props.onPressIn as () => void)())
      expect(controlStyle(dismiss as never)).toMatchObject({ backgroundColor: tokens.bgHover, transform: [{ scale: 1 }] })
      await act(() => (dismiss!.props.onPressOut as () => void)())
      await act(() => { for (const listener of listeners) listener(false) })
    } finally {
      spy.mockRestore()
    }
  })

  it('shows no press feedback and triggers zero renders on a blocked row or a pending dismiss control', async () => {
    const blockedEvent = createMockCalendarSyncEvent({
      isRecurring: true,
      recurrenceRule: 'RRULE:FREQ=DAILY;UNTIL=20260701T043000Z',
      startDate: '2026-01-01',
      startTime: '00:30',
      startUtc: '2026-01-01T05:30:00Z',
      recurrenceTimeZone: null,
    })
    let tree!: ReactTestRenderer
    let renders = 0
    await act(() => {
      tree = create(withProviders(
        <Profiler id="blocked-calendar-sync-row" onRender={() => { renders += 1 }}>
          <CalendarSyncEventRow
            event={blockedEvent}
            weekStartDay={1}
            selected={false}
            isReviewMode
            suggestionId="suggestion-1"
            dismissPending
            styles={createStyles()}
            tokens={tokens}
            t={translate}
            onToggle={vi.fn()}
            onDismiss={vi.fn()}
          />
        </Profiler>,
      ))
    })
    const before = renders
    const [body, dismiss] = tree.root.findAll((node) => String(node.type) === 'Pressable')
    await act(() => (body!.props.onPressIn as () => void)())
    expect(viewStyle(tree, 'calendar-event-feedback').backgroundColor).toBe('transparent')
    expect(viewStyle(tree, 'calendar-event-fill').backgroundColor).toBe(tokens.bgElev)
    await act(() => (body!.props.onPressOut as () => void)())

    await act(() => (dismiss!.props.onPressIn as () => void)())
    expect(controlStyle(dismiss as never)).toMatchObject({ backgroundColor: 'transparent', opacity: 0.6, transform: [{ scale: 1 }] })
    await act(() => (dismiss!.props.onPressOut as () => void)())

    expect(renders - before).toBe(0)
  })
})
