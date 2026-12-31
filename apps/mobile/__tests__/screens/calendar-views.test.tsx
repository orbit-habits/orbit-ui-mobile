import { stubRead, requests, server, settle, startHabitDetailApi, stopHabitDetailApi } from '../support/habit-detail-api'
import React from 'react'
import { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import CalendarScreen from '@/app/(tabs)/calendar'
import { renderCalendar, unmountCalendars } from '../support/calendar-render'
import { CalendarAgendaView } from '@/app/(tabs)/calendar/_components/calendar-agenda-view'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { RootScrollProvider } from '@/components/shell/root-scroll-context'
import { DestinationTabBar } from '@/components/navigation/destination-tab-bar'
import { __setScrollToImpl } from '../../test-mocks/react-native'

vi.mock('expo-web-browser', () => ({ WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened', LOCKED: 'locked' }, maybeCompleteAuthSession: () => ({ type: 'failed' }), openAuthSessionAsync: () => Promise.resolve({ type: 'cancel' }) }))

 
type Node = { type: unknown; props: Record<string, any>; findAll: (predicate: (node: Node) => boolean) => Node[] }

const habit = () => makeHabitScheduleItem({ id: 'stretch', title: 'Stretch', dueTime: '08:00', scheduledDates: ['2026-08-10', '2026-08-15', '2026-08-17'], children: [], hasSubHabits: false })
let month: { habits: unknown[]; logs: Record<string, unknown[]> }
let monthStatus: number | 'network' = 200
const calendarReads = () => {
  stubRead(API.habits.calendarMonth, () => {
    if (monthStatus === 'network') throw new TypeError('Network request failed')
    return monthStatus === 200 ? Response.json(month) : Response.json({ error: 'month unavailable' }, { status: monthStatus })
  })
  stubRead(API.calendar.events, () => Response.json([]))
  stubRead(API.calendar.calendars, () => Response.json([]))
  stubRead(API.calendar.autoSyncState, () => Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }))
  stubRead(API.calendar.autoSyncSuggestions, () => Response.json([]))
}

const withRole = (root: Node, role: string) => root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === role)
const press = async (node: Node) => { await act(() => { (node.props.onPress as () => void)() }) }
const buttonNamed = (root: Node, name: string | RegExp) => {
  const found = withRole(root, 'button').find((node) => typeof node.props.accessibilityLabel === 'string' && (typeof name === 'string' ? node.props.accessibilityLabel === name : name.test(node.props.accessibilityLabel)))
  if (!found) throw new Error(`No button named ${String(name)}`)
  return found
}
const points = (root: Node) => root.findAll((node) => node.props.testID === 'calendar-grid')[0]?.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'button') ?? []
const radios = (root: Node) => withRole(root, 'radio')
const nameOf = (radio: Node) => /^segment-(\w+)-/.exec(String(radio.props.testID))?.[1]
const pressable = (root: Node, text: string) => {
  const found = root.findAll((node) => node.type === 'Pressable' && typeof node.props.onPress === 'function' && node.findAll((inner) => inner.type === 'Text' && inner.props.children === text).length > 0)[0]
  if (!found) throw new Error(`No control with the text ${text}`)
  return found
}
const texts = (root: Node) => root.findAll((node) => node.type === 'Text').flatMap((node) => React.Children.toArray(node.props.children).filter((child): child is string | number => typeof child === 'string' || typeof child === 'number').map(String))
const monthReads = () => requests.filter((request) => request.path === API.habits.calendarMonth)

beforeEach(async () => {
  await startHabitDetailApi('2026-08-15T12:00:00Z')
  server.profile = { ...server.profile, timeZone: 'UTC', weekStartDay: 1, hasProAccess: true, hasGoogleConnection: true }
  month = { habits: [habit()], logs: { stretch: [{ id: 'log-1', date: '2026-08-10', value: 1, createdAtUtc: '2026-08-10T09:00:00Z' }] } }
  monthStatus = 200
  calendarReads()
})
afterEach(async () => { await unmountCalendars(); await stopHabitDetailApi() })

describe('CalendarScreen on the phone', () => {
  it('holds the four views in one switch with the month checked, and each press changes the body', async () => {
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    expect(radios(tree.root).map(nameOf)).toEqual(['month', 'week', 'range', 'agenda'])
    expect(texts(tree.root)).toEqual(expect.arrayContaining(['calendar.view.month', 'calendar.view.week', 'calendar.view.range', 'calendar.view.agenda']))
    expect(radios(tree.root).map((radio) => radio.props.accessibilityState.checked)).toEqual([true, false, false, false])
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).not.toHaveLength(0)
    for (const [index, body] of [[1, 'calendar-week-strings'], [2, 'calendar-range-view'], [3, 'calendar-agenda-view']] as const) {
      await press(radios(tree.root)[index]!)
      await settle(client)
      expect(radios(tree.root)[index]!.props.accessibilityState.checked).toBe(true)
      expect(radios(tree.root).filter((radio) => radio.props.accessibilityState.checked)).toHaveLength(1)
      expect(tree.root.findAll((node) => node.props.testID === body)).not.toHaveLength(0)
      expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).toHaveLength(0)
    }
    await press(radios(tree.root)[0]!)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).not.toHaveLength(0)
  })

  it('moves the month with the arrows, reads the range of the new month and goes back to today from the title', async () => {
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    expect(monthReads()).not.toHaveLength(0)
    const first = monthReads().length
    await press(buttonNamed(tree.root, 'common.nextMonth'))
    await settle(client)
    expect(monthReads().length).toBeGreaterThan(first)
    expect(monthReads().at(-1)!.path).toBe(API.habits.calendarMonth)
    expect(points(tree.root)).toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-month-empty')).not.toHaveLength(0)
    expect(texts(tree.root)).toContain('calendar.futureMonth')
    expect(texts(tree.root)).toContain('September')
    const title = buttonNamed(tree.root, /dates.goToToday/)
    expect(title.props.accessibilityState).toMatchObject({ disabled: false })
    await press(title)
    await settle(client)
    expect(points(tree.root)).toHaveLength(31)
    expect(texts(tree.root)).toContain('August')
    await press(buttonNamed(tree.root, 'common.previousMonth'))
    await settle(client)
    expect(texts(tree.root)).toContain('July')
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-month-empty')).not.toHaveLength(0)
  })

  it('marks today in the grid and names it for a screen reader', async () => {
    const { tree } = await renderCalendar(<CalendarScreen />)
    const named = points(tree.root).map((point) => String(point.props.accessibilityLabel))
    expect(named).toHaveLength(31)
    expect(named.filter((name) => name.includes('calendar.dayCell.today'))).toHaveLength(1)
    expect(named.findIndex((name) => name.includes('calendar.dayCell.today'))).toBe(14)
    expect(buttonNamed(tree.root, /dates.goToToday/).props.accessibilityState).toMatchObject({ disabled: true })
  })

  it('opens the page of a selected day with its habits, and the arrow closes it', async () => {
    stubRead(API.calendar.autoSyncState, () => Response.json({ enabled: false, status: 'Idle', lastSyncedAt: null, hasGoogleConnection: true }))
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    await press(points(tree.root)[16]!)
    await settle(client)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).toHaveLength(0)
    expect(texts(tree.root)).toContain('August 17')
    expect(texts(tree.root)).toContain('Stretch')
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-day-sync')).not.toHaveLength(0)
    await press(buttonNamed(tree.root, 'common.goBack'))
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).not.toHaveLength(0)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-day-sync')).toHaveLength(0)
  })

  it('returns from the day page to the month with the back key of the phone', async () => {
    const { tree } = await renderCalendar(<CalendarScreen />)
    await press(points(tree.root)[16]!)
    let handled = false
    await act(() => { handled = dismissTopOverlay('system-back') })
    expect(handled).toBe(true)
    expect(tree.root.findAll((node) => node.props.testID === 'calendar-grid')).not.toHaveLength(0)
    expect(dismissTopOverlay('system-back')).toBe(false)
  })

  it('keeps the grid and the day of a month to come that has habits', async () => {
    month = { ...month, habits: [makeHabitScheduleItem({ id: 'stretch', title: 'Stretch', scheduledDates: ['2026-09-01'], children: [], hasSubHabits: false })] }
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    await press(buttonNamed(tree.root, 'common.nextMonth'))
    await settle(client)
    expect(points(tree.root)).toHaveLength(30)
    expect(texts(tree.root)).toEqual(expect.arrayContaining(['calendar.futureMonth', 'Stretch']))
  })

  it('keeps the arrows when a month does not load', async () => {
    stubRead(API.habits.calendarMonth, url => url.searchParams.get('dateFrom') === '2026-07-01'
      ? Response.json({ error: 'month unavailable' }, { status: 400 })
      : Response.json(month))
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    expect(texts(tree.root)).not.toContain('calendar.loadError')
    await press(buttonNamed(tree.root, 'common.previousMonth'))
    await settle(client)
    expect(texts(tree.root)).toContain('calendar.loadError')
    await press(buttonNamed(tree.root, 'common.nextMonth'))
    await settle(client)
    expect(points(tree.root)).toHaveLength(31)
  })

  it('shows three figures of the month with their names', async () => {
    const { tree } = await renderCalendar(<CalendarScreen />)
    const shown = texts(tree.root)
    for (const name of ['calendar.bestStreak', 'calendar.totalLogs', 'calendar.missedCount']) expect(shown).toContain(name)
    expect(shown.indexOf('calendar.totalLogs')).toBeGreaterThan(shown.indexOf('calendar.bestStreak'))
  })

  it('holds the month and year, the legend, the calendars and the habit switch in the options menu', async () => {
    const { tree } = await renderCalendar(<CalendarScreen />)
    await press(buttonNamed(tree.root, 'calendar.options'))
    const shown = texts(tree.root)
    for (const name of ['calendar.showRecurringShort', 'calendar.monthPicker', 'calendar.legendTitle', 'calendar.calendars.title', 'settings.theme.switchToLight']) expect(shown).toContain(name)
    expect(tree.root.findAll((node) => node.props.accessibilityRole === 'switch')).not.toHaveLength(0)
  })

  it('shows the quiet month and no grid when no habit is scheduled', async () => {
    month = { habits: [], logs: {} }
    const { tree } = await renderCalendar(<CalendarScreen />)
    expect(points(tree.root)).toHaveLength(0)
    expect(withRole(tree.root, 'radio')).not.toHaveLength(0)
  })

  it('shows the load error and reads again on retry', async () => {
    monthStatus = 500
    const { tree, client } = await renderCalendar(<CalendarScreen />, { settled: false })
    await settle(client)
    expect(texts(tree.root)).toContain('calendar.loadError')
    const reads = monthReads().length
    monthStatus = 200
    await press(pressable(tree.root, 'calendar.retry'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    expect(monthReads().length).toBeGreaterThan(reads)
    expect(points(tree.root)).toHaveLength(31)
  })

  it('says that the read needs a connection when the network is gone', async () => {
    monthStatus = 'network'
    const { tree, client } = await renderCalendar(<CalendarScreen />, { settled: false })
    await settle(client)
    expect(texts(tree.root)).toContain('offline.description')
    expect(texts(tree.root)).not.toContain('calendar.loadError')
  })

  it('shows one named loading region and no day to press during the first read', async () => {
    let answer!: (response: Response) => void
    stubRead(API.habits.calendarMonth, url => url.searchParams.get('dateFrom') === '2026-08-01'
      ? new Promise<Response>((resolve) => { answer = resolve })
      : Response.json({ habits: [], logs: {} }))
    const { tree, client } = await renderCalendar(<CalendarScreen />, { settled: false })
    const regions = tree.root.findAll((node) => node.props.accessibilityRole === 'progressbar' && node.props.testID === 'page-skeleton-month')
    expect(regions.length).toBeGreaterThan(0)
    expect(regions[0]!.props).toMatchObject({ accessibilityLabel: 'calendar.loading', accessibilityState: { busy: true } })
    expect(points(tree.root)).toHaveLength(0)
    await act(() => { answer(Response.json(month)) })
    await settle(client)
    expect(points(tree.root)).toHaveLength(31)
  })

  it('gives the page a new scroller on a view switch so that it starts at the top', async () => {
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    const scroller = () => tree.root.findAll((node) => ['ScrollView', 'FlatList'].includes(String(node.type)) && !node.props.horizontal && typeof node.props.onScroll === 'function')[0]
    const before = scroller()
    await press(radios(tree.root)[1]!)
    await settle(client)
    expect(scroller()).not.toBe(before)
  })

  it('scrolls the page to the top when the open Calendar item of the bar is pressed', async () => {
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    try {
      const { tree } = await renderCalendar(<RootScrollProvider><CalendarScreen /><DestinationTabBar pathname="/calendar" /></RootScrollProvider>)
      const open = withRole(tree.root, 'tab').find((node) => (node.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true)
      expect(open).toBeDefined()
      await press(open!)
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ y: 0, animated: false })
    } finally {
      __setScrollToImpl(() => {})
    }
  })

  it('names each day with its date and its state, and marks a future day as read only', async () => {
    const { tree } = await renderCalendar(<CalendarScreen />)
    const named = points(tree.root).map((point) => String(point.props.accessibilityLabel))
    expect(named[9]).toContain('1 calendar.dayCell.of 1')
    expect(named[9]).not.toContain('calendar.dayCell.readOnly')
    expect(named[16]).toContain('calendar.dayCell.future')
    expect(named[16]).toContain('calendar.dayCell.readOnly')
    expect(named[14]).not.toContain('calendar.dayCell.readOnly')
    expect(named[0]).toContain('calendar.dayCell.notScheduled')
  })

  it('reads the state of a day by the day of the account, not of the device', async () => {
    server.profile = { ...server.profile, timeZone: 'Pacific/Kiritimati' }
    const { tree } = await renderCalendar(<CalendarScreen />)
    await press(points(tree.root)[14]!)
    const names = tree.root.findAll((node) => typeof node.props.accessibilityLabel === 'string').map((node) => String(node.props.accessibilityLabel))
    expect([...names, ...texts(tree.root)].join('|')).toContain('calendar.status.missed')
  })

  it('says that an event with no hour takes the whole day in the agenda', async () => {
    const event = { id: 'trip', title: 'Trip', description: null, startDate: '2026-08-15', startTime: null, endTime: null, isRecurring: false, recurrenceRule: null, reminders: [] }
    const { tree } = await renderCalendar(<CalendarAgendaView startDate={new Date(2026, 7, 15)} dayMap={new Map()} events={[event]} displayTime={(time) => time} todayKey="2026-08-15" nowTime={null} showEventSource={false} onImportEvent={vi.fn()} />)
    expect(texts(tree.root)).toEqual(expect.arrayContaining(['Trip', 'calendar.timeGrid.allDay']))
    expect(texts(tree.root)).not.toContain('calendar.timeGrid.noSetTime')
  })

  it('hides the recurring habits from the month when the habit switch is turned off', async () => {
    const { tree, client } = await renderCalendar(<CalendarScreen />)
    expect(texts(tree.root)).toContain('Stretch')
    await press(buttonNamed(tree.root, 'calendar.options'))
    const toggle = tree.root.findAll((node) => node.props.accessibilityRole === 'switch')[0]!
    await act(() => { ((toggle.props.onValueChange ?? toggle.props.onPress) as (value: boolean) => void)(false) })
    await settle(client)
    expect(texts(tree.root)).not.toContain('Stretch')
  })
})
