import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockCalendarSyncEvent, createMockProfile } from '@orbit/shared/__tests__/factories'
import { installHabitHookHarness } from '@/__tests__/support/habit-hook-harness'
import { CalendarImportContent, type CalendarImportActionHandle, type CalendarImportActionState } from '@/components/calendar-sync/calendar-import-content'

vi.mock('expo-router', () => ({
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
  const [action, setAction] = React.useState<CalendarImportActionState | null>(null)
  const actionRef = React.useRef<CalendarImportActionHandle>(null)
  const { t } = useTranslation()
  return <>
    <CalendarImportContent reviewMode={false} initialEventId={null} onClose={(afterClose) => afterClose?.()} onGoToHabits={() => {}} actionRef={actionRef} onActionStateChange={setAction} />
    {action ? <ImportButton disabled={action.disabled} label={t('calendar.importButton', { count: action.count })} onPress={() => actionRef.current?.importSelected()} /> : null}
  </>
}
function ImportButton(props: { disabled: boolean; label: string; onPress: () => void }) {
  return React.createElement('ImportButton', props)
}

describe('calendar import of more than 100 events on Android', () => {
  let tree: ReactTestRenderer | undefined
  afterEach(() => { void act(() => { tree?.unmount() }) })

  it('sends two bulk create requests of 100 and 1 habits and shows one result', async () => {
    harness.setRoute(`GET ${API.profile.get}`, () => Response.json(createMockProfile({ timeZone: 'UTC', hasProAccess: true })))
    harness.setRoute(`GET ${API.calendar.events}`, () => Response.json(events))
    harness.setRoute(`GET ${API.calendar.autoSyncState}`, () => Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }))
    harness.setRoute(`GET ${API.calendar.autoSyncSuggestions}`, () => Response.json([]))
    harness.setRoute(`GET ${API.calendar.calendars}`, () => Response.json([]))
    harness.setRoute(`POST ${API.habits.bulk}`, (request) => Response.json({
      results: (request.body as { habits: { title: string }[] }).habits.map((habit, index) => ({ index, status: 'Success', habitId: `id-${habit.title}`, title: habit.title, error: null, field: null })),
    }))
    await act(async () => {
      tree = create(<QueryClientProvider client={harness.queryClient}><ImportScreen /></QueryClientProvider>)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await vi.waitFor(() => expect(tree!.root.findAllByType('ImportButton')).toHaveLength(1))
    await act(async () => { (tree!.root.findAllByType('ImportButton')[0]!.props as { onPress: () => void }).onPress(); await new Promise((resolve) => setTimeout(resolve, 0)) })

    await vi.waitFor(() => expect(tree!.root.findAll((node) => node.props.children === 'calendar.importDone').length).toBeGreaterThan(0))
    expect(harness.requests.filter((request) => request.method === 'POST' && request.path === API.habits.bulk).map((request) => (request.body as { habits: unknown[] }).habits.length)).toEqual([100, 1])
  })
})
