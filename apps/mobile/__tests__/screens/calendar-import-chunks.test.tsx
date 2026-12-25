import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockCalendarSyncEvent, createMockProfile } from '@orbit/shared/__tests__/factories'
import { installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { CalendarImportContent } from '@/components/calendar-sync/calendar-import-content'
import { advanceAccountGeneration } from '@/lib/session-epoch'

vi.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: () => {}, replace: () => {}, back: () => {} }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (callback: () => void | (() => void)) => { React.useEffect(() => callback(), [callback]) },
}))

vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: () => Promise.resolve({ type: 'cancel' }), WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss' } }))
vi.mock('expo-linking', () => ({ useLinkingURL: () => null }))

const harness = installHabitHookHarness()

const events = Array.from({ length: 101 }, (_, index) => createMockCalendarSyncEvent({
  id: `event-${index}`, title: `Event ${index}`, startDate: '2025-06-01', startTime: '08:00', endTime: '09:00',
}))

function ImportScreen() {
  return <CalendarImportContent reviewMode={false} initialEventId={null} onClose={(afterClose) => afterClose?.()} onGoToHabits={() => {}} />
}
const importButton = (root: ReactTestRenderer['root']) => root.findAll((node) => typeof node.props.onClick === 'function' && typeof node.props.children === 'string' && /^(Import|calendar\.importButton)/.test(node.props.children))

describe('calendar import of more than 100 events on Android', () => {
  let tree: ReactTestRenderer | undefined
  afterEach(() => { void act(() => { tree?.unmount() }) })

  async function openImport() {
    harness.setRoute(`GET ${API.profile.get}`, () => Response.json(createMockProfile({ timeZone: 'UTC', hasProAccess: true })))
    harness.setRoute(`GET ${API.calendar.events}`, () => Response.json(events))
    harness.setRoute(`GET ${API.calendar.autoSyncState}`, () => Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }))
    harness.setRoute(`GET ${API.calendar.autoSyncSuggestions}`, () => Response.json([]))
    harness.setRoute(`GET ${API.calendar.calendars}`, () => Response.json([]))
    harness.setRoute(`POST ${API.habits.bulk}`, (request) => createdAll(request.body))
    await act(async () => {
      tree = create(<QueryClientProvider client={harness.queryClient}><ImportScreen /></QueryClientProvider>)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await vi.waitFor(() => expect(importButton(tree!.root).length).toBeGreaterThan(0))
  }
  const bulkSizes = () => harness.requests.filter((request) => request.method === 'POST' && request.path === API.habits.bulk).map((request) => (request.body as { habits: unknown[] }).habits.length)
  const createdAll = (body: unknown) => Response.json({
    results: (body as { habits: { title: string }[] }).habits.map((habit, index) => ({ index, status: 'Success', habitId: `id-${habit.title}`, title: habit.title, error: null, field: null })),
  })

  it('sends two bulk create requests of 100 and 1 habits and shows one result', async () => {
    await openImport()
    await act(async () => { (importButton(tree!.root)[0]!.props as { onClick: () => void }).onClick(); await new Promise((resolve) => setTimeout(resolve, 0)) })

    await vi.waitFor(() => expect(tree!.root.findAll((node) => node.props.accessibilityRole === 'header' && node.props.accessibilityLabel === 'calendar.doneTitle').length).toBeGreaterThan(0))
    expect(bulkSizes()).toEqual([100, 1])
  })

  it('sends no event of the first account after another account signs in', async () => {
    await openImport()
    harness.setRoute(`POST ${API.habits.bulk}`, (request) => { advanceAccountGeneration(); return createdAll(request.body) })
    await act(async () => { (importButton(tree!.root)[0]!.props as { onClick: () => void }).onClick(); await new Promise((resolve) => setTimeout(resolve, 50)) })

    expect(bulkSizes()).toEqual([100])
    expect(tree!.root.findAll((node) => node.props.accessibilityLabel === 'calendar.doneTitle')).toHaveLength(0)
  })
})
