import React, { useLayoutEffect } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { QueryClient } from '@tanstack/react-query'
import { API, habitDetailSchema, habitKeys, type HabitScheduleChild, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { useAppToastStore } from '@/stores/app-toast-store'
import { apiCalls, bulkLogItems, bulkSkipItems, clickRowCheck, clickRowMenuAction, confirmSheet, findPromptDialog, queryPromptDialog, holdSheetExit, markLogged, renderHabitList, server, setServerCookieAccount, settle, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'

const [TODAY, YESTERDAY, TOMORROW] = ['2026-09-12', '2026-09-11', '2026-09-13'] as const
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ROOT, PARENT, CHILD, SECOND, THIRD, SIBLING, PARENT_B, CHILD_B] = [uuid(1), uuid(2), uuid(3), uuid(4), uuid(5), uuid(6), uuid(7), uuid(8)] as const
const pendingOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending' as const, logId: null }] })
const doneOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], isCompleted: true, isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: `done-${date}` }] })
const matchesTodayRowSearch = (id: string) => [{ field: 'title' as const, value: id }]
const makeChild = (id: string, overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild => createMockHabitScheduleChild({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const makeRoot = (id: string, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem => createMockHabitScheduleItem({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const okLog = (id: string) => { server.habits = markLogged(server.habits, new Set([id])); return Response.json({ logId: `log-${id}`, isFirstCompletionToday: false, currentStreak: 1 }) }
const fail500 = () => Response.json({ error: 'rejected' }, { status: 500 })
const afterFirstFrame = () => act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve, 0)) }))
const skipRow = async (id: string) => { await clickRowMenuAction(id, 'habits.actions.skip'); await afterFirstFrame() }
const drillInto = async (client: QueryClient, id: string) => { await clickRowMenuAction(id, 'habits.actions.openSubHabits'); await settle(client) }
const refetchHabits = async (client: QueryClient, items = server.habits) => { server.habits = items; await act(async () => { await client.refetchQueries({ queryKey: habitKeys.lists() }); await new Promise((resolve) => setTimeout(resolve, 0)) }) }
const confirmParentLog = () => confirmSheet('habits.autoLogParentTitle', 'habits.autoLogParentConfirm')
const confirmAllAncestors = async (title: string) => { await findPromptDialog(title); fireEvent.click(screen.getAllByRole('checkbox')[1]!); await confirmSheet(title, 'chat.pendingOp.action.applyChanges') }
function holdPath(match: (path: string) => boolean, reply: () => Response) {
  const held: (() => void)[] = []
  server.handleWrite = (req) => match(req.path) ? new Promise<Response>((resolve) => { held.push(() => resolve(reply())) }) : undefined
  return async () => act(async () => { for (const finish of held.splice(0)) finish() })
}
function seedChain(options: { mixed?: boolean; date?: string } = {}) {
  const date = options.date ?? TODAY
  const parent = makeChild(PARENT, { title: 'Parent', ...pendingOn(date), hasSubHabits: true, children: [makeChild(CHILD, { title: 'Child', ...pendingOn(date) })] })
  server.habits = [makeRoot(ROOT, { title: 'Root', ...pendingOn(date), hasSubHabits: true, children: [parent, ...(options.mixed ? [makeChild(SIBLING, doneOn(date))] : [])] })]
}
function ConfirmInLayout({ confirm }: Readonly<{ confirm: boolean }>) {
  useLayoutEffect(() => { if (confirm) fireEvent.click(screen.getByRole('button', { name: 'habits.autoLogParentConfirm' })) }, [confirm])
  return null
}
beforeEach(() => startHabitListApi('2026-09-12T09:00:00.000Z'))
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

it.each(['cancel', 'nearest', 'toggle-all'] as const)('settles ancestor selection mode %s', async (mode) => {
  seedChain()
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await clickRowCheck(CHILD)
  await findPromptDialog('habits.autoLogParentTitle')
  const checked = () => screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))
  expect(checked()).toEqual(['true', 'false'])
  if (mode === 'cancel') await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'common.notNow' })) })
  else {
    if (mode === 'toggle-all') { fireEvent.click(screen.getAllByRole('checkbox')[1]!); expect(checked()).toEqual(['true', 'true']); fireEvent.click(screen.getAllByRole('checkbox')[0]!); expect(checked()).toEqual(['false', 'false']); fireEvent.click(screen.getAllByRole('checkbox')[1]!) }
    await confirmSheet('habits.autoLogParentTitle', 'chat.pendingOp.action.applyChanges')
  }
  await settle(client)
  expect(bulkSkipItems()).toEqual([])
  expect(bulkLogItems()).toEqual(mode === 'cancel' ? [] : mode === 'nearest' ? [[{ habitId: PARENT, date: TODAY }]] : [[{ habitId: PARENT, date: TODAY }, { habitId: ROOT, date: TODAY }]])
})
it.each(['ordered', 'skip-500', 'skip-failed', 'log-400'] as const)('settles or halts a mixed chain (%s)', async (outcome) => {
  seedChain({ mixed: true })
  const releaseSkip = outcome === 'ordered' ? holdPath((path) => path === API.habits.bulkSkip, () => Response.json({ results: [{ index: 0, habitId: PARENT, status: 'Success', error: null }] })) : null
  if (!releaseSkip) server.handleWrite = (req) => {
    if (req.path === API.habits.bulkSkip && outcome !== 'log-400') return outcome === 'skip-500' ? fail500() : Response.json({ results: [{ index: 0, habitId: PARENT, status: 'Failed', error: 'rejected' }] })
    return req.path === API.habits.bulkLog && outcome === 'log-400' ? Response.json({ error: 'rejected' }, { status: 400 }) : undefined
  }
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await skipRow(CHILD)
  await confirmAllAncestors('habits.autoSkipParentTitle')
  if (releaseSkip) { await waitFor(() => expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])); expect(bulkLogItems()).toEqual([]); await releaseSkip(); await settle(client); expect(bulkLogItems()).toEqual([[{ habitId: ROOT, date: TODAY }]]); return }
  await settle(client)
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])
  expect(bulkLogItems()).toEqual(outcome === 'log-400' ? [[{ habitId: ROOT, date: TODAY }]] : [])
  expect(useAppToastStore.getState().currentToast).not.toBeNull()
})
it.each([false, true].flatMap((absent) => [false, true].flatMap((isBadHabit) => (['log', 'skip'] as const).map((first) => ({ absent, isBadHabit, first })))))('prompts in drill (absent=$absent bad=$isBadHabit first=$first)', async ({ absent, isBadHabit, first }) => {
  const children = [makeChild(CHILD, { isBadHabit }), makeChild(SECOND, { isBadHabit })]
  const parent = makeChild(PARENT, { title: 'Parent', isBadHabit, hasSubHabits: true, children: absent ? [] : children })
  server.habits = [makeRoot(ROOT, { hasSubHabits: true, children: [parent] })]
  server.details.set(PARENT, habitDetailSchema.parse({ ...parent, parentId: ROOT, children, createdAtUtc: '2026-09-01T00:00:00Z', reminderEnabled: false, reminderTimes: [], scheduledReminders: [] }))
  const titleKey = isBadHabit ? 'habits.autoSlipParentTitle' : 'habits.autoLogParentTitle'
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await (first === 'log' ? clickRowCheck(CHILD) : skipRow(CHILD))
  await settle(client)
  expect(queryPromptDialog(titleKey)).toBeNull()
  await (first === 'log' ? skipRow(SECOND) : clickRowCheck(SECOND))
  await confirmSheet(titleKey, isBadHabit ? 'habits.autoSlipParentConfirm' : 'chat.pendingOp.action.applyChanges')
  await settle(client)
  expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }]])
})
it('ignores a bad child slip when its good sibling is complete', async () => {
  server.habits = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, { isBadHabit: true }), makeChild(SECOND, doneOn())] })]
  const { client } = await renderHabitList()
  await clickRowCheck(CHILD)
  await waitForLazyContent()
  await settle(client)
  expect(queryPromptDialog('habits.autoLogParentTitle')).toBeNull()
  expect(bulkLogItems()).toEqual([])
})
it.each(['rapid-fail', 'unrelated-pending', 'unrelated-failed', 'trigger-fail'] as const)('coordinates parent bulk log with in-flight child writes (%s)', async (scenario) => {
  const resolvers = new Map<string, (res: Response) => void>()
  server.handleWrite = (req) => { const id = req.path.match(/^\/api\/habits\/(?!bulk\/)([^/]+)\/log$/)?.[1]; return id ? new Promise<Response>((resolve) => { resolvers.set(id, resolve) }) : undefined }
  if (scenario === 'rapid-fail') {
    server.habits = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD), makeChild(SECOND), makeChild(THIRD)] })]
    const { client } = await renderHabitList()
    await drillInto(client, PARENT)
    for (const id of [CHILD, SECOND, THIRD]) await clickRowCheck(id)
    await findPromptDialog('habits.autoLogParentTitle')
    await act(async () => { resolvers.get(CHILD)!(fail500()) })
    await waitFor(() => expect(queryPromptDialog('habits.autoLogParentTitle')).toBeNull())
    await act(async () => { resolvers.get(SECOND)!(okLog(SECOND)); resolvers.get(THIRD)!(okLog(THIRD)) })
    await settle(client)
    expect(bulkLogItems()).toEqual([])
    return
  }
  server.habits = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD)] }), ...(scenario === 'trigger-fail' ? [] : [makeRoot(SIBLING)])]
  const { client } = await renderHabitList({ view: 'all', selectedDate: new Date(`${TODAY}T12:00:00Z`) })
  if (scenario !== 'trigger-fail') await clickRowCheck(SIBLING)
  await clickRowCheck(CHILD)
  await confirmParentLog()
  expect(bulkLogItems()).toEqual([])
  if (scenario === 'trigger-fail') { await act(async () => { resolvers.get(CHILD)!(fail500()) }); await settle(client); expect(bulkLogItems()).toEqual([]); return }
  if (scenario === 'unrelated-failed') await act(async () => { resolvers.get(SIBLING)!(fail500()) })
  await act(async () => { resolvers.get(CHILD)!(okLog(CHILD)) })
  await waitFor(() => expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }]]))
  if (scenario === 'unrelated-pending') await act(async () => { resolvers.get(SIBLING)!(fail500()) })
  await settle(client)
})
it.each(['grandparent', 'historical', 'single', 'snapshot-lag', 'overdue', 'burst'] as const)('logs ancestor chains (%s)', async (kind) => {
  if (kind === 'grandparent' || kind === 'historical') {
    const date = kind === 'historical' ? YESTERDAY : TODAY
    seedChain({ date })
    if (kind === 'grandparent') server.habits[0]!.children[0]!.children[0] = makeChild(CHILD, doneOn(date))
    const { client } = await renderHabitList(kind === 'historical' ? { view: 'today', searchQuery: 'title', filters: { dateFrom: date, dateTo: date, includeOverdue: true }, selectedDate: new Date(`${date}T12:00:00Z`) } : {})
    if (kind === 'grandparent') { await clickRowCheck(PARENT); await confirmParentLog(); await settle(client); expect(bulkLogItems()).toEqual([[{ habitId: ROOT, date }]]); return }
    await clickRowCheck(CHILD)
    await confirmAllAncestors('habits.autoLogParentTitle')
    await settle(client)
    expect(apiCalls('POST', API.habits.log(CHILD))[0]?.body).toEqual({ date })
    expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date }, { habitId: ROOT, date }]])
    return
  }
  const children = kind === 'snapshot-lag' ? [makeChild(CHILD, doneOn()), makeChild(SECOND)] : kind === 'burst' ? [makeChild(CHILD, doneOn()), makeChild(SECOND, doneOn()), makeChild(THIRD, doneOn())] : [makeChild(CHILD, doneOn())]
  server.habits = [makeRoot(PARENT, { ...(kind === 'overdue' ? { isOverdue: true, dueDate: YESTERDAY, scheduledDates: [], instances: [] } : {}), hasSubHabits: true, children })]
  const { client, ref } = await renderHabitList()
  await act(async () => { for (const id of kind === 'snapshot-lag' ? [SECOND] : children.map((item) => item.id)) { if (kind !== 'burst') ref.current?.markRecentlyCompleted(id); ref.current?.checkAndPromptParentLog(id) } })
  expect(bulkLogItems()).toEqual([])
  await confirmParentLog()
  await settle(client)
  expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }]])
})
it.each(['child-incomplete', 'parent-logged', 'one-time-postponed', 'recurring-postponed'] as const)('closes prompt without bulk log on refetch (%s)', async (mode) => {
  const postponed = mode === 'one-time-postponed' || mode === 'recurring-postponed'
  const frequencyUnit = mode === 'one-time-postponed' ? null : 'Day'
  server.habits = [makeRoot(PARENT, { frequencyUnit, ...(postponed ? { dueDate: TODAY, scheduledDates: [], instances: [] } : {}), hasSubHabits: true, children: [makeChild(CHILD, doneOn())] })]
  const { client, ref } = await renderHabitList()
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  await findPromptDialog('habits.autoLogParentTitle')
  await refetchHabits(client, [makeRoot(PARENT, { frequencyUnit, ...(mode === 'parent-logged' ? doneOn() : {}), ...(postponed ? { dueDate: TOMORROW, scheduledDates: [], instances: [] } : {}), hasSubHabits: true, children: [makeChild(CHILD, mode === 'child-incomplete' ? {} : doneOn())] })])
  await waitFor(() => expect(queryPromptDialog('habits.autoLogParentTitle')).toBeNull())
  expect(bulkLogItems()).toEqual([])
})
it.each(['window-closed', 'account-mismatch', 'dedup'] as const)('blocks or deduplicates confirmed parent settlement (%s)', async (mode) => {
  if (mode === 'window-closed') { server.profile = { ...server.profile, timeZone: 'Pacific/Honolulu' }; vi.setSystemTime(new Date('2026-09-20T09:59:00Z')) }
  server.habits = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, doneOn())] })]
  const { client, ref } = await renderHabitList(mode === 'window-closed' ? { view: 'today', searchQuery: 'title', selectedDate: new Date(`${TODAY}T12:00:00Z`) } : {})
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  await findPromptDialog('habits.autoLogParentTitle')
  if (mode !== 'dedup') {
    if (mode === 'window-closed') vi.setSystemTime(new Date('2026-09-20T10:01:00Z'))
    else setServerCookieAccount('account-b')
    await confirmParentLog()
    await settle(client)
    expect(bulkLogItems()).toEqual([])
    return
  }
  await confirmParentLog()
  await settle(client)
  await refetchHabits(client, [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, doneOn())] })])
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  expect(bulkLogItems()).toHaveLength(1)
  await refetchHabits(client, [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD)] })])
  await refetchHabits(client, [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, doneOn())] })])
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  await confirmParentLog()
  await settle(client)
  expect(bulkLogItems()).toHaveLength(2)
})
it.each([['after effects', true], ['before effects', true], ['before effects', false], ['after delayed dismissal', true]] as const)('switches to bulk skip on flexible skip %s (completed=%s)', async (timing, completed) => {
  server.habits = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, completed ? doneOn() : {})] })]
  const { client, ref, rerenderList } = await renderHabitList({}, { extra: <ConfirmInLayout confirm={false} /> })
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  await findPromptDialog('habits.autoLogParentTitle')
  const exit = timing === 'after delayed dismissal' ? holdSheetExit() : null
  if (exit) { await confirmParentLog(); await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) }); expect(exit.isPending).toBe(true); expect(bulkLogItems()).toEqual([]) }
  const skippedChild = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, { isFlexible: true, flexibleTarget: 1, flexibleCompleted: 1 })] })]
  server.habits = skippedChild
  await act(async () => { vi.setSystemTime(Date.now() + 1); client.setQueriesData({ queryKey: habitKeys.lists() }, () => skippedChild); rerenderList({}, <ConfirmInLayout confirm={timing === 'before effects'} />) })
  if (timing === 'after effects') await confirmSheet('habits.autoSkipParentTitle', 'habits.autoSkipParentConfirm')
  if (exit) await exit.flush()
  await settle(client)
  expect(bulkLogItems()).toEqual([])
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])
})
it('queues confirmations when concurrent row skips complete two mixed parents', async () => {
  server.habits = [makeRoot(PARENT, { title: 'Parent A', hasSubHabits: true, children: [makeChild(CHILD, doneOn()), makeChild(SECOND)] }), makeRoot(PARENT_B, { title: 'Parent B', hasSubHabits: true, children: [makeChild(THIRD, doneOn()), makeChild(CHILD_B)] })]
  const releaseSkips = holdPath((path) => path.endsWith('/skip'), () => new Response(null, { status: 204 }))
  const { client } = await renderHabitList({ view: 'all' })
  await skipRow(SECOND)
  await skipRow(CHILD_B)
  const exit = holdSheetExit()
  await releaseSkips()
  await waitForLazyContent()
  for (const name of ['Parent A', 'Parent B']) { expect(await screen.findByText(`habits.autoLogParentMessage({"name":"${name}"})`)).toBeVisible(); await confirmParentLog(); await exit.flush() }
  await settle(client)
  expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }], [{ habitId: PARENT_B, date: TODAY }]])
})
it('keeps one selected chain settled after stale settlement data', async () => {
  server.habits = [makeRoot(ROOT, { hasSubHabits: true, children: [makeChild(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, doneOn()), makeChild(SECOND)] })] })]
  const releaseBulk = holdPath((path) => path === API.habits.bulkLog, () => Response.json({ results: [{ index: 0, habitId: PARENT, status: 'Success', logId: 'a', error: null }, { index: 1, habitId: ROOT, status: 'Success', logId: 'b', error: null }] }))
  const { client } = await renderHabitList({ view: 'all' })
  await drillInto(client, PARENT)
  await skipRow(SECOND)
  await confirmAllAncestors('habits.autoLogParentTitle')
  await waitFor(() => expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }, { habitId: ROOT, date: TODAY }]]))
  await refetchHabits(client)
  await releaseBulk()
  await settle(client)
  expect(bulkLogItems()).toHaveLength(1)
})
it.each(['confirm', 'undo', 'date-changed'] as const)('handles row skip mixed-parent %s', async (kind) => {
  if (kind === 'date-changed') {
    const both = { dueDate: YESTERDAY, scheduledDates: [YESTERDAY, TODAY], instances: [{ date: YESTERDAY, status: 'Pending' as const, logId: null }] }
    server.habits = [makeRoot(PARENT, { ...both, hasSubHabits: true, children: [makeChild(CHILD, both)] })]
    const releaseSkip = holdPath((path) => path.endsWith('/skip'), () => new Response(null, { status: 204 }))
    const { client, rerenderList } = await renderHabitList({ filters: { dateFrom: YESTERDAY, dateTo: YESTERDAY, includeOverdue: true }, selectedDate: new Date(`${YESTERDAY}T12:00:00Z`) })
    await skipRow(CHILD)
    act(() => { rerenderList({ filters: { dateFrom: TODAY, dateTo: TODAY, includeOverdue: true }, selectedDate: new Date(`${TODAY}T12:00:00Z`) }) })
    await releaseSkip()
    await settle(client)
    expect(bulkLogItems()).toEqual([])
    return
  }
  const original = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, doneOn()), makeChild(SECOND, { title: 'Pending child' })] })]
  server.habits = original
  server.handleWrite = (req) => { if (req.path.endsWith('/skip')) server.habits = [{ ...original[0]!, children: [original[0]!.children[0]!] }]; if (req.path.endsWith('/undo')) server.habits = original; return undefined }
  const { client } = await renderHabitList({ view: 'all' })
  await skipRow(SECOND)
  await findPromptDialog('habits.autoLogParentTitle')
  expect(bulkLogItems()).toEqual([])
  if (kind === 'confirm') { await confirmParentLog(); await settle(client); expect(bulkLogItems()).toEqual([[{ habitId: PARENT, date: TODAY }]]); return }
  await settle(client)
  await act(async () => { useAppToastStore.getState().triggerAction() })
  await settle(client)
  await screen.findByRole('group', { name: 'Pending child' })
  await waitFor(() => expect(queryPromptDialog('habits.autoLogParentTitle')).toBeNull())
  expect(bulkLogItems()).toEqual([])
})
