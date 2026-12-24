import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { onlineManager, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ACHIEVEMENT_EVENT_KEYS } from '@orbit/shared/types/gamification'
import { useDismissCalendarSuggestion, useRunCalendarSyncNow, useSetCalendarAutoSync } from '@/hooks/use-calendar-auto-sync'
import { useSetSelectedCalendars } from '@/hooks/use-calendars'
import { useCreateChecklistTemplate, useDeleteChecklistTemplate } from '@/hooks/use-checklist-templates'
import { useCorrectHabitDose } from '@/hooks/use-correct-habit-dose'
import { useRepairStreak, useReportEvent } from '@/hooks/use-gamification'
import { useHabitPhraseRead } from '@/hooks/use-habit-phrase-read'
import { useHabitSuggestion } from '@/hooks/use-habit-suggestion'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useResolveClarification } from '@/hooks/use-resolve-clarification'
import { useSuggestTags } from '@/hooks/use-tags'
import { setAccountId } from '@/lib/account-scope'
import { clear, getAll } from '@/lib/offline-queue'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/stores/auth-store'

type State = { isConnected: boolean; isInternetReachable: boolean }
const net = vi.hoisted(() => ({ online: true, listeners: new Set<(state: { isConnected: boolean; isInternetReachable: boolean }) => void>() }))

vi.mock('@react-native-community/netinfo', () => ({
  default: {
    addEventListener: (listener: (state: State) => void) => { net.listeners.add(listener); return () => { net.listeners.delete(listener) } },
    fetch: () => Promise.resolve({ isConnected: net.online, isInternetReachable: net.online }),
  },
}))
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }))
vi.mock('expo-sqlite', async () => (await import('@/__tests__/support/offline-replay-harness')).sqliteBoundary)
vi.mock('@react-native-async-storage/async-storage', async () => (await import('@/__tests__/support/offline-replay-harness')).asyncStorageBoundary)

const request = vi.fn(() => Promise.reject(new TypeError('Network request failed')))
let renderer: ReactTestRenderer

async function renderHook<T>(useHook: () => T): Promise<() => T> {
  let value!: T
  function Probe() { value = useHook(); return null }
  await act(() => { renderer = create(<QueryClientProvider client={queryClient}><Probe /></QueryClientProvider>) })
  return () => value
}

async function setConnectivity(online: boolean): Promise<void> {
  net.online = online
  await act(() => { for (const listener of net.listeners) listener({ isConnected: online, isInternetReachable: online }) })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', request)
  setAccountId('user-1')
  useAuthStore.setState({ sessionPhase: 'signed-in', isAuthenticated: true, user: { userId: 'user-1' } } as never)
})

afterEach(async () => {
  await setConnectivity(true)
  await act(() => { renderer.unmount() })
  queryClient.clear()
  clear()
  request.mockClear()
  vi.unstubAllGlobals()
})

it('queues a habit log that a person taps while offline', async () => {
  const log = await renderHook(useLogHabit)
  await setConnectivity(false)
  await act(() => { log().mutate({ habitId: 'habit-1', date: '2026-08-29', intent: 'log' }) })
  await vi.waitFor(() => expect(getAll()).toHaveLength(1))
})

const unqueued: [string, () => { mutateAsync: (variables: never) => Promise<unknown> }, unknown][] = [
  ['calendar auto sync', useSetCalendarAutoSync, { enabled: true }],
  ['calendar sync now', useRunCalendarSyncNow, undefined],
  ['calendar suggestion dismissal', useDismissCalendarSuggestion, { id: 'suggestion-1' }],
  ['selected calendars', useSetSelectedCalendars, { id: 'calendar-1', isSynced: true }],
  ['template creation', useCreateChecklistTemplate, { name: 'Morning', items: ['Water'] }],
  ['template deletion', useDeleteChecklistTemplate, 'template-1'],
  ['dose correction', () => useCorrectHabitDose('habit-1'), { logId: 'log-1', takenAtUtc: '2026-08-29T10:00:00.000Z' }],
  ['streak repair', () => useRepairStreak(null), ['2026-08-28']],
  ['phrase read', useHabitPhraseRead, { phrase: 'run daily', language: 'en' }],
  ['habit suggestion', useHabitSuggestion, { title: 'Run', language: 'en' }],
  ['clarification', useResolveClarification, { operationId: 'operation-1', value: 'daily' }],
  ['tag suggestion', useSuggestTags, { title: 'Run', description: null, language: 'en' }],
]

it.each(unqueued)('fails the unqueued %s at once while offline', async (_name, useHook, variables) => {
  const mutation = await renderHook(useHook)
  await setConnectivity(false)
  const outcome = vi.fn()
  await act(() => { mutation().mutateAsync(variables as never).then(() => outcome('sent'), () => outcome('failed')) })
  await vi.waitFor(() => expect(outcome).toHaveBeenCalledWith('failed'))
  expect(queryClient.isMutating()).toBe(0)
})

it('holds an achievement event while offline and sends it after the network returns', async () => {
  const report = await renderHook(useReportEvent)
  await setConnectivity(false)
  await act(() => { report().mutate(ACHIEVEMENT_EVENT_KEYS.wrappedViewed) })
  expect(request).not.toHaveBeenCalled()
  expect(onlineManager.isOnline()).toBe(false)
  await setConnectivity(true)
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
})
