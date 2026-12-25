import React from 'react'
import { StyleSheet, type ViewStyle } from 'react-native'
import { act } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import CalendarScreen from '@/app/(tabs)/calendar'
import { renderCalendar, unmountCalendars } from '../support/calendar-render'
import { stubRead, server, settle, startHabitDetailApi, stopHabitDetailApi } from '../support/habit-detail-api'

vi.mock('expo-web-browser', () => ({ WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened', LOCKED: 'locked' }, maybeCompleteAuthSession: () => ({ type: 'failed' }), openAuthSessionAsync: () => Promise.resolve({ type: 'cancel' }) }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

type Node = { type: unknown; props: Record<string, any>; parent: Node | null; findAll: (predicate: (node: Node) => boolean) => Node[] }

const HABITS = 60
const day = '2026-08-15'
const habits = Array.from({ length: HABITS }, (_, index) => makeHabitScheduleItem({ id: `habit-${index}`, title: `Habit ${index}`, dueTime: index % 2 ? '08:00' : '18:00', scheduledDates: [day], children: [], hasSubHabits: false }))

beforeEach(async () => {
  await startHabitDetailApi(`${day}T12:00:00Z`)
  server.profile = { ...server.profile, timeZone: 'UTC', weekStartDay: 1, hasProAccess: true }
  stubRead(API.habits.calendarMonth, () => Response.json({ habits, logs: {} }))
  for (const path of [API.calendar.events, API.calendar.calendars, API.calendar.autoSyncSuggestions]) stubRead(path, () => Response.json([]))
  stubRead(API.calendar.autoSyncState, () => Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: false }))
})
afterEach(async () => { await unmountCalendars(); await stopHabitDetailApi() })

const listsAround = (node: Node) => {
  const lists: Node[] = []
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type === 'FlatList') lists.push(parent)
  return lists
}
const open = async (view: string) => {
  const { tree, client } = await renderCalendar(<CalendarScreen />)
  const root = tree.root as unknown as Node
  const radio = root.findAll((node) => node.type === 'Pressable' && String(node.props.testID).startsWith(`segment-${view}-`))[0]!
  await act(() => { (radio.props.onPress as () => void)() })
  await settle(client)
  return root
}

it.each(['month', 'range', 'agenda'])('keeps the habits of a long day in a list that the page list windows, in the %s view', async (view) => {
  const root = await open(view)
  const rows = root.findAll((node) => node.type === 'Pressable' && String(node.props.accessibilityLabel).includes('Habit 1'))
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    const [list, page] = listsAround(row)
    expect(list?.props.data.length).toBeGreaterThanOrEqual(HABITS)
    expect(list?.props.scrollEnabled).toBe(false)
    expect(page?.props.scrollEnabled).not.toBe(false)
  }
})

it('draws one note for each hour of the week string, not one for each habit', async () => {
  const root = await open('week')
  const strings = root.findAll((node) => node.props.testID === 'calendar-week-strings' && node.type !== undefined)[0]!
  const notes = strings.findAll((node) => node.type === 'View' && (StyleSheet.flatten(node.props.style as ViewStyle) as ViewStyle | undefined)?.borderWidth === 2)
  expect(notes).toHaveLength(2)
  const names = strings.findAll((node) => node.type === 'Pressable').map((node) => String(node.props.accessibilityLabel))
  expect(names.filter((name) => name.includes('calendar.dayDetail.completionSummary'))).toHaveLength(1)
  expect(names.filter((name) => name.includes('Habit'))).toHaveLength(0)
})
