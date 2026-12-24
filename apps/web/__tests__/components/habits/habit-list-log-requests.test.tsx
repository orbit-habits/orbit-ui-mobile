import React, { useLayoutEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryClient } from '@tanstack/react-query'
import { API, habitDetailSchema, type HabitScheduleChild, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { habitKeys } from '@orbit/shared/query'
import { createHabitViewItems, createHabitViewScheduleItems } from '@orbit/shared/__tests__/habit-view-fixtures'
import { makeMonthlyChildDaySchedule } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitListHandle } from '@/components/habits/habit-list'
import { apiCalls, bulkLogItems, clickRowCheck, clickRowMenuAction, confirmSheet, findPromptDialog, queryPromptDialog, markLogged, renderHabitList, requests, server, setServerCookieAccount, settle, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'
import { useAuthStore } from '@/stores/auth-store'

const [TODAY, YESTERDAY, TOMORROW, WEEK_AGO] = ['2026-09-12', '2026-09-11', '2026-09-13', '2026-09-05'] as const
const pendingOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending' as const, logId: null }] })
const doneOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], isCompleted: true, isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: `done-${date}` }] })
const matchesTodayRowSearch = (id: string) => [{ field: 'title' as const, value: id }]
const makeChild = (id: string, overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild => createMockHabitScheduleChild({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const makeRoot = (id: string, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem => createMockHabitScheduleItem({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const onDate = (date: string) => ({ view: 'today' as const, searchQuery: 'title', filters: { dateFrom: date, dateTo: date, includeOverdue: true }, selectedDate: new Date(`${date}T09:00:00Z`) })
const logBodies = (id: string) => apiCalls('POST', API.habits.log(id)).map((req) => req.body)
const writes = () => requests.filter((req) => req.method !== 'GET').map((req) => `${req.method} ${req.path}`)
const rowCopies = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-habit-id="${id}"]`)]
const liveRow = (id: string) => rowCopies(id).find((copy) => !copy.closest('[inert]'))
const checkStatus = (id: string) => liveRow(id)?.querySelector('[data-habit-check]')?.getAttribute('data-status')
const drillInto = async (client: QueryClient, id: string) => { await clickRowMenuAction(id, 'habits.actions.openSubHabits'); await settle(client) }
function serveLogToggle(list: 'habits' | 'general', id: string) {
  const pending = server[list]
  let logged = false
  server.handleWrite = (req) => {
    if (req.path !== API.habits.log(id)) return undefined
    logged = !logged
    server[list] = logged ? markLogged(pending, new Set([id])).map((item) => item.id === id ? { ...item, isOverdue: false } : item) : pending
    return Response.json({ logId: `log-${id}`, isFirstCompletionToday: false, currentStreak: 0 })
  }
}
function ResolveInLayout({ list, date }: Readonly<{ list: React.RefObject<HabitListHandle | null>; date: string | null }>) {
  useLayoutEffect(() => { if (date) list.current?.settleBulkHabitResolutions([{ habitId: 'child', mode: 'log' }], date) }, [list, date])
  return null
}
beforeEach(() => startHabitListApi('2026-09-12T09:00:00.000Z'))
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

it.each(['overdue', 'parent'] as const)('logs the %s row with no date and renders it done', async (kind) => {
  const id = kind === 'overdue' ? 'overdue-1' : 'parent'
  server.habits = [kind === 'overdue' ? makeRoot(id, { isOverdue: true, frequencyUnit: null, dueDate: YESTERDAY, scheduledDates: [], instances: [] }) : makeRoot(id, { children: [makeChild('child')] })]
  const { client } = await renderHabitList({ showCompleted: true })
  await clickRowCheck(id)
  await settle(client)
  expect(logBodies(id)).toEqual([undefined])
  expect(checkStatus(id)).toBe('done')
})
it.each(['all', 'general'] as const)('logs and unlogs the %s row with no date', async (view) => {
  const [id, list] = view === 'all' ? ['overdue', 'habits'] as const : ['general', 'general'] as const
  server.habits = createHabitViewScheduleItems(TODAY)
  server.general = createHabitViewItems(TODAY, 'general')
  serveLogToggle(list, id)
  const { client } = await renderHabitList({ view, filters: view === 'general' ? { isGeneral: true } : {}, selectedDate: new Date('2000-01-01T12:00:00Z'), showCompleted: true })
  await clickRowCheck(id)
  await settle(client)
  expect(logBodies(id)).toEqual([undefined])
  expect(checkStatus(id)).toBe('done')
  await waitFor(() => expect(rowCopies(id)).toHaveLength(1))
  await clickRowCheck(id)
  await settle(client)
  expect(logBodies(id)).toEqual([undefined, undefined])
  expect(checkStatus(id)).not.toBe('done')
})
it('sends the viewed date when it logs a past occurrence', async () => {
  server.habits = [makeRoot('h-1', pendingOn(WEEK_AGO))]
  const { client } = await renderHabitList(onDate(WEEK_AGO))
  await clickRowCheck('h-1')
  await settle(client)
  expect(logBodies('h-1')).toEqual([{ date: WEEK_AGO }])
})
it('unlogs only the viewed historical occurrence', async () => {
  const occurrences = (logged: string[]) => makeRoot('h-1', { isCompleted: logged.includes(YESTERDAY), isLoggedInRange: logged.includes(YESTERDAY), dueDate: YESTERDAY, scheduledDates: [YESTERDAY, TODAY], instances: [YESTERDAY, TODAY].map((date) => logged.includes(date) ? { date, status: 'Completed' as const, logId: `log-${date}` } : { date, status: 'Pending' as const, logId: null }) })
  server.habits = [occurrences([YESTERDAY])]
  server.handleWrite = (req) => {
    const date = (req.body as { date?: string } | undefined)?.date ?? TODAY
    server.habits = [occurrences(date === YESTERDAY ? [] : [YESTERDAY, date])]
    return Response.json({ logId: `log-${date}`, isFirstCompletionToday: false, currentStreak: 0 })
  }
  const { client } = await renderHabitList({ ...onDate(YESTERDAY), showCompleted: true })
  expect(checkStatus('h-1')).toBe('done')
  await clickRowCheck('h-1')
  await settle(client)
  expect(writes()).toEqual([`POST ${API.habits.log('h-1')}`])
  expect(logBodies('h-1')).toEqual([{ date: YESTERDAY }])
  expect(checkStatus('h-1')).not.toBe('done')
})
it.each([['one-time', null, true], ['recurring', 'Day', false]] as const)('handles a drill-only %s child on the selected future date', async (_kind, frequencyUnit, permitted) => {
  const child = makeChild('off-date', { frequencyUnit, frequencyQuantity: frequencyUnit ? 1 : null, dueDate: '2027-01-01', scheduledDates: [], instances: [] })
  const parent = makeRoot('parent', { ...pendingOn(TOMORROW), hasSubHabits: true, children: [] })
  server.habits = [parent]
  server.details.set(parent.id, habitDetailSchema.parse({ ...parent, parentId: null, children: [child], reminderEnabled: false, reminderTimes: [], scheduledReminders: [] }))
  const { client } = await renderHabitList(onDate(TOMORROW))
  await drillInto(client, parent.id)
  await clickRowCheck(child.id)
  await settle(client)
  expect(logBodies(child.id)).toEqual(permitted ? [{ date: TOMORROW }] : [])
})
it('does not block another habit while the refetch of a log runs', async () => {
  server.habits = [makeRoot('h-1', { isOverdue: true }), makeRoot('h-2')]
  const { client } = await renderHabitList({ showCompleted: true })
  const listReads = () => apiCalls('GET', API.habits.list).length
  const before = listReads()
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  server.handleRead = (req) => req.path === API.habits.list ? held.then(() => Response.json({ items: server.habits, page: 1, pageSize: 200, totalCount: 2, totalPages: 1 })) : undefined
  await clickRowCheck('h-1')
  await waitFor(() => expect(listReads()).toBeGreaterThan(before))
  await clickRowCheck('h-2')
  await waitFor(() => expect(logBodies('h-2')).toEqual([undefined]))
  expect(client.isFetching({ queryKey: habitKeys.lists() })).toBeGreaterThan(0)
  server.handleRead = undefined
  await act(async () => { release(); await held })
  await settle(client)
  expect(['h-1', 'h-2'].map(checkStatus)).toEqual(['done', 'done'])
})
it('sends no log when the session holds another account', async () => {
  server.habits = [makeRoot('h-1')]
  const { client } = await renderHabitList()
  setServerCookieAccount('account-b')
  await clickRowCheck('h-1')
  await settle(client)
  expect(writes()).toEqual([])
  expect(checkStatus('h-1')).not.toBe('done')
})
it.each(['{Enter}', ' '])('logs from the focused check control with %s', async (key) => {
  server.habits = [makeRoot('first')]
  const { client } = await renderHabitList()
  liveRow('first')!.querySelector<HTMLElement>('[data-habit-row-control="check"]')!.focus()
  await userEvent.setup().keyboard(key)
  await waitFor(() => expect(logBodies('first')).not.toEqual([]))
  await settle(client)
  expect(logBodies('first')).toEqual([undefined])
})
it('keeps grandchild depth when it logs the grandchild', async () => {
  server.habits = [makeRoot('parent', { children: [makeChild('branch', { children: [makeChild('first'), makeChild('second')] })] })]
  const { client } = await renderHabitList({ view: 'all', showCompleted: true })
  expect(liveRow('first')).toHaveAttribute('data-depth', '2')
  await clickRowCheck('first')
  await settle(client)
  expect(logBodies('first')).toEqual([undefined])
  expect(liveRow('first')).toHaveAttribute('data-depth', '2')
})
it('logs the child before it settles the confirmed grandparent', async () => {
  server.habits = [makeRoot('grandparent', { children: [makeChild('child', { children: [makeChild('grandchild', doneOn())] })] })]
  const { client } = await renderHabitList()
  await clickRowCheck('child')
  await confirmSheet('habits.autoLogParentTitle', 'habits.autoLogParentConfirm')
  await settle(client)
  expect(logBodies('child')).toEqual([undefined])
  expect(bulkLogItems()).toEqual([[{ habitId: 'grandparent', date: TODAY }]])
})
it('logs a historical child once before its confirmed ancestors', async () => {
  server.habits = [makeRoot('grandparent', { ...pendingOn(YESTERDAY), children: [makeChild('parent', { ...pendingOn(YESTERDAY), children: [makeChild('child', pendingOn(YESTERDAY))] })] })]
  const { client } = await renderHabitList(onDate(YESTERDAY))
  await clickRowCheck('child')
  await findPromptDialog('habits.autoLogParentTitle')
  expect(logBodies('child')).toEqual([{ date: YESTERDAY }])
  fireEvent.click(screen.getAllByRole('checkbox')[1]!)
  await confirmSheet('habits.autoLogParentTitle', 'chat.pendingOp.action.applyChanges')
  await settle(client)
  expect(logBodies('child')).toEqual([{ date: YESTERDAY }])
  expect(bulkLogItems()).toEqual([[{ habitId: 'parent', date: YESTERDAY }, { habitId: 'grandparent', date: YESTERDAY }]])
})
it.each([true, false])('sends no log for a child that the selected date does not schedule (skipped=%s)', async (skipped) => {
  const schedule = makeMonthlyChildDaySchedule(TODAY, '2026-10-12')
  schedule.children[0]!.isSkippedOnDate = skipped
  server.habits = [schedule]
  const { client } = await renderHabitList({ view: 'all', showCompleted: true })
  expect(liveRow('child-1')!.querySelector('[data-habit-row-control="check"]')).toHaveAttribute('aria-disabled', 'true')
  await clickRowCheck('child-1')
  await settle(client)
  expect(writes()).toEqual([])
})
it('blocks a completion outside the account window before it sends a write', async () => {
  vi.setSystemTime(new Date('2026-09-11T10:30:00Z'))
  server.profile = { ...server.profile, timeZone: 'Pacific/Kiritimati' }
  server.habits = [makeRoot('account-window', pendingOn('2026-09-04'))]
  const { client } = await renderHabitList(onDate('2026-09-04'))
  expect(liveRow('account-window')!.querySelector('[data-habit-row-control="check"]')).toHaveAttribute('aria-disabled', 'true')
  await clickRowCheck('account-window')
  await settle(client)
  expect(writes()).toEqual([])
})
it.each([['handle', 'log'], ['handle', 'skip'], ['layout', 'log']] as const)('sends no write for a delayed bulk result after the date changes (%s, %s)', async (timing, mode) => {
  const both = { dueDate: YESTERDAY, scheduledDates: [YESTERDAY, TODAY], instances: [{ date: YESTERDAY, status: 'Pending' as const, logId: null }, { date: TODAY, status: 'Pending' as const, logId: null }] }
  server.habits = [makeRoot('parent', { ...both, children: [makeChild('child', both)] })]
  const { client, ref, rerenderList } = await renderHabitList(onDate(YESTERDAY))
  act(() => { rerenderList(onDate(TODAY), timing === 'layout' ? <ResolveInLayout list={ref} date={YESTERDAY} /> : null) })
  if (timing === 'handle') act(() => { ref.current?.settleBulkHabitResolutions([{ habitId: 'child', mode }], YESTERDAY) })
  await settle(client)
  expect(writes()).toEqual([])
  expect(checkStatus('child')).not.toBe('done')
})
it.each(['same', 'changed'] as const)('settles the parent after a row skip only for the held account (%s)', async (account) => {
  server.habits = [makeRoot('parent', { children: [makeChild('child', doneOn()), makeChild('second')] })]
  let release: () => void = () => {}
  server.handleWrite = (req) => req.path === '/api/habits/second/skip' ? new Promise<Response>((resolve) => { release = () => resolve(new Response(null, { status: 204 })) }) : undefined
  const { client } = await renderHabitList({ view: 'all' })
  await clickRowMenuAction('second', 'habits.actions.skip')
  await waitFor(() => expect(apiCalls('POST', '/api/habits/second/skip')).toHaveLength(1))
  await act(async () => { if (account === 'changed') { setServerCookieAccount('account-b'); useAuthStore.getState().setAuth({ userId: 'account-b', name: 'Bea', email: 'account-b@example.com' }) } release() })
  await settle(client)
  if (account === 'same') { expect(await findPromptDialog('habits.autoLogParentTitle')).toBeVisible(); return }
  expect(queryPromptDialog('habits.autoLogParentTitle')).toBeNull()
  expect(writes()).toEqual(['POST /api/habits/second/skip'])
})
