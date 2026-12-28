import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { QueryClient } from '@tanstack/react-query'
import { API, habitKeys, skipHabitRequestSchema, type HabitScheduleChild, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { useAppToastStore } from '@/stores/app-toast-store'
import { apiCalls, bulkLogItems, bulkSkipItems, clickRowMenuAction, confirmSheet, findPromptDialog, queryPromptDialog, requests, renderHabitList, server, setServerCookieAccount, settle, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'

const [TODAY, YESTERDAY, TOMORROW] = ['2026-09-12', '2026-09-11', '2026-09-13'] as const
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ROOT, PARENT, CHILD, SECOND] = [uuid(1), uuid(2), uuid(3), uuid(4)] as const
const pendingOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending' as const, logId: null }] })
const doneOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], isCompleted: true, isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: `done-${date}` }] })
const matchesTodayRowSearch = (id: string) => [{ field: 'title' as const, value: id }]
const makeChild = (id: string, overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild => createMockHabitScheduleChild({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const makeRoot = (id: string, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem => createMockHabitScheduleItem({ id, title: id, ...pendingOn(), searchMatches: matchesTodayRowSearch(id), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const skipCalls = (id: string) => apiCalls('POST', API.habits.skip(id))
const parentWrites = (id: string) => [...skipCalls(id), ...apiCalls('POST', API.habits.log(id))]
const afterFirstFrame = () => act(() => new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve, 0)) }))
const skipRow = async (id: string) => { await clickRowMenuAction(id, 'habits.actions.skip'); await afterFirstFrame() }
const answerSkip = async (words: string) => { fireEvent.click(await screen.findByText((text) => text.startsWith(words))); await afterFirstFrame() }
const drillInto = async (client: QueryClient, id: string) => { await clickRowMenuAction(id, 'habits.actions.openSubHabits'); await settle(client) }
const confirmAllAncestors = async (title: string) => { await findPromptDialog(title); fireEvent.click(screen.getAllByRole('checkbox')[1]!); await confirmSheet(title, 'chat.pendingOp.action.applyChanges') }
const noDialog = (name: string) => expect(queryPromptDialog(name)).toBeNull()
const dayOf = (date: string) => ({ view: 'today' as const, searchQuery: 'title', filters: { dateFrom: date, dateTo: date, includeOverdue: true }, selectedDate: new Date(`${date}T12:00:00Z`) })
const rowMenuItems = async (id: string) => {
  await act(async () => { fireEvent.click(document.querySelector<HTMLElement>(`[data-habit-id="${id}"] [data-habit-row-control="menu"]`)!) })
  await waitForLazyContent()
  return screen.queryAllByRole('menuitem').map((item) => item.textContent)
}
function holdSkips(reply: () => Response = () => new Response(null, { status: 204 })) {
  const held: (() => void)[] = []
  server.handleWrite = (req) => req.path.endsWith('/skip') ? new Promise<Response>((resolve) => { held.push(() => resolve(reply())) }) : undefined
  return async () => act(async () => { for (const finish of held.splice(0)) finish() })
}
function seedChain(date: string = TODAY) {
  const parent = makeChild(PARENT, { title: 'Parent', ...pendingOn(date), hasSubHabits: true, children: [makeChild(CHILD, { title: 'Child', ...pendingOn(date) })] })
  server.habits = [makeRoot(ROOT, { title: 'Root', ...pendingOn(date), hasSubHabits: true, children: [parent] })]
}
const withoutChild = (id: string, items: readonly HabitScheduleItem[]): HabitScheduleItem[] => items.map((item) => ({ ...item, children: item.children.filter((child) => child.id !== id).map((child) => ({ ...child, children: child.children.filter((grand) => grand.id !== id) })) }))
beforeEach(() => startHabitListApi('2026-09-12T09:00:00.000Z'))
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

const todosRows = () => [
  makeRoot(uuid(11), { title: 'Future', ...pendingOn(TOMORROW), instances: [] }),
  makeRoot(uuid(12), { title: 'Routine', hasSubHabits: true, children: [makeChild(uuid(13), { title: 'Today child' }), makeChild(uuid(14), { title: 'Later child', ...pendingOn(TOMORROW), instances: [] })] }),
  makeRoot(uuid(15), { title: 'Overdue', isOverdue: true, dueDate: YESTERDAY, scheduledDates: [], instances: [] }),
  makeRoot(uuid(16), { title: 'One time', frequencyUnit: null, dueDate: TOMORROW, scheduledDates: [], instances: [] }),
]
it.each([uuid(11), uuid(14)])('withholds current-day Skip from the future recurring Todos row %s', async (id) => {
  server.habits = todosRows()
  const { client } = await renderHabitList({ view: 'all', filters: {} })
  if (id === uuid(14)) await drillInto(client, uuid(12))
  const items = await rowMenuItems(id)
  expect(items.length).toBeGreaterThan(0)
  expect(items).not.toContain('habits.actions.skip')
  expect(requests.filter((req) => req.method !== 'GET')).toEqual([])
})
it.each([uuid(12), uuid(15), uuid(16)])('keeps current-day Skip or postponement available for the Todos row %s', async (id) => {
  server.habits = todosRows()
  const { client } = await renderHabitList({ view: 'all', filters: {} })
  await skipRow(id)
  if (id === uuid(12)) await answerSkip('habits.skipQuestion.only(')
  await settle(client)
  expect(skipCalls(id).map((req) => ({ date: (req.body as { date: string }).date }))).toEqual([{ date: TODAY }])
  expect(skipHabitRequestSchema.safeParse(skipCalls(id)[0]!.body).success).toBe(true)
})
describe('the skip of a habit with open sub-habits', () => {
  const skippedIds = () => bulkSkipItems().flat().map((item) => item.habitId)
  it('writes nothing before the answer and nothing after a close', async () => {
    seedChain()
    const { client } = await renderHabitList({ view: 'all', filters: {} })
    await skipRow(ROOT)
    expect(await screen.findByText('habits.skipQuestion.title')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }))
    await settle(client)
    expect(requests.filter((req) => req.method !== 'GET')).toEqual([])
    expect(screen.queryByText('habits.skipQuestion.title')).toBeNull()
  })
  it('skips the habit and the sub-habits of all levels as one request', async () => {
    seedChain()
    const { client } = await renderHabitList({ view: 'all', filters: {} })
    await skipRow(ROOT)
    await answerSkip('habits.skipQuestion.allHint(')
    await settle(client)
    expect(skippedIds()).toEqual([ROOT, PARENT, CHILD])
    expect(skipCalls(ROOT)).toEqual([])
  })
  it('skips only the sub-habits that the person chooses, and a group takes what is inside it', async () => {
    seedChain()
    const { client } = await renderHabitList({ view: 'all', filters: {} })
    await skipRow(ROOT)
    await answerSkip('habits.skipQuestion.pick')
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
    fireEvent.click(screen.getByRole('checkbox', { name: 'Parent' }))
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))).toEqual(['false', 'true', 'true'])
    await answerSkip('habits.skipQuestion.confirm')
    await settle(client)
    expect(skippedIds()).toEqual([PARENT, CHILD])
  })
})
it('keeps the skip of a Todos row that has a today child available inside the drill', async () => {
  server.habits = todosRows()
  const { client } = await renderHabitList({ view: 'all', filters: {} })
  await drillInto(client, uuid(12))
  await skipRow(uuid(13))
  await settle(client)
  expect(skipCalls(uuid(13)).map((req) => (req.body as { date: string }).date)).toEqual([TODAY])
})

it.each([['recurring', 'Day', false], ['weekly flexible', 'Week', true], ['monthly flexible', 'Month', true], ['one-time', null, false]] as const)('skips a %s row without a sheet and restores it through the undo endpoint', async (_kind, frequencyUnit, isFlexible) => {
  const row = makeRoot(CHILD, { title: 'Walk', frequencyUnit, isFlexible, flexibleTarget: isFlexible ? 1 : null, flexibleCompleted: isFlexible ? 0 : null })
  server.habits = [row]
  server.handleWrite = (req) => { if (req.path.endsWith('/skip')) server.habits = []; if (req.path.endsWith('/undo')) server.habits = [row]; return undefined }
  const { client } = await renderHabitList()
  await skipRow(CHILD)
  await settle(client)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(skipCalls(CHILD)).toHaveLength(1)
  const body = skipHabitRequestSchema.parse(skipCalls(CHILD)[0]!.body)
  expect(body.date).toBe(TODAY)
  expect(body.skipId).toMatch(/^[0-9a-f-]{36}$/)
  await waitFor(() => expect(screen.queryByText('Walk')).toBeNull())
  expect(useAppToastStore.getState().currentToast?.toast).toMatchObject({ kind: 'neutral', message: frequencyUnit === null ? 'undo.habitPostponed' : 'undo.habitSkipped', actionLabel: 'undo.action' })
  await act(async () => { useAppToastStore.getState().triggerAction() })
  await settle(client)
  expect(apiCalls('POST', API.habits.undoSkip(CHILD, body.skipId!))).toHaveLength(1)
  expect(await screen.findByText('Walk')).toBeInTheDocument()
})
it('keeps a confirmed skip out of the done state while the list refreshes', async () => {
  server.habits = [makeRoot(CHILD, { title: 'Walk' })]
  const release = holdSkips()
  await renderHabitList()
  await skipRow(CHILD)
  expect(skipCalls(CHILD)).toHaveLength(1)
  expect(document.querySelector(`[data-habit-id="${CHILD}"] [data-habit-row-control="check"] [data-habit-check]`)?.getAttribute('data-status')).toBe('empty')
  await release()
  expect(apiCalls('POST', API.habits.log(CHILD))).toEqual([])
})

it('offers one skip chain with only the nearest ancestor selected', async () => {
  seedChain()
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await skipRow(CHILD)
  await findPromptDialog('habits.autoSkipParentTitle')
  expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-checked'))).toEqual(['true', 'false'])
  await confirmSheet('habits.autoSkipParentTitle', 'chat.pendingOp.action.applyChanges')
  await settle(client)
  expect(skipCalls(CHILD)).toHaveLength(1)
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])
  expect(bulkLogItems()).toEqual([])
  noDialog('habits.autoSkipParentTitle')
})
it('opens a skip prompt before its child request resolves and releases it on failure', async () => {
  seedChain()
  const release = holdSkips(() => Response.json({ error: 'rejected' }, { status: 500 }))
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await skipRow(CHILD)
  await findPromptDialog('habits.autoSkipParentTitle')
  expect(skipCalls(CHILD)).toHaveLength(1)
  await release()
  await waitFor(() => noDialog('habits.autoSkipParentTitle'))
  await settle(client)
  expect(bulkSkipItems()).toEqual([])
})
it('settles a skip chain after the refreshed list omits the skipped child', async () => {
  seedChain()
  const { client } = await renderHabitList()
  await drillInto(client, PARENT)
  await skipRow(CHILD)
  await findPromptDialog('habits.autoSkipParentTitle')
  server.habits = withoutChild(CHILD, server.habits)
  server.habits[0]!.children[0]!.children = []
  await act(async () => { await client.refetchQueries({ queryKey: habitKeys.lists() }); await new Promise((resolve) => setTimeout(resolve, 0)) })
  await confirmSheet('habits.autoSkipParentTitle', 'chat.pendingOp.action.applyChanges')
  await settle(client)
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])
})
it('skips the final child and every ancestor on the viewed historical date', async () => {
  seedChain(YESTERDAY)
  const { client } = await renderHabitList(dayOf(YESTERDAY))
  await drillInto(client, PARENT)
  await skipRow(CHILD)
  await confirmAllAncestors('habits.autoSkipParentTitle')
  await settle(client)
  expect(skipCalls(CHILD).map((req) => (req.body as { date: string }).date)).toEqual([YESTERDAY])
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: YESTERDAY, skipId: expect.any(String) }, { habitId: ROOT, date: YESTERDAY, skipId: expect.any(String) }]])
})
it('asks before skipping the parent once every sub-habit is skipped', async () => {
  server.habits = [makeRoot(PARENT, { title: 'Parent', hasSubHabits: true, scheduledDates: [TODAY, TOMORROW], children: [makeChild(CHILD), makeChild(SECOND)] })]
  const { client } = await renderHabitList({ view: 'all' })
  await skipRow(CHILD)
  await settle(client)
  expect(bulkSkipItems()).toEqual([])
  server.handleWrite = (req) => { if (req.path === API.habits.skip(SECOND)) server.habits = [{ ...server.habits[0]!, children: [] }]; return undefined }
  await skipRow(SECOND)
  await findPromptDialog('habits.autoSkipParentTitle')
  expect(skipCalls(CHILD)).toHaveLength(1)
  expect(skipCalls(SECOND)).toHaveLength(1)
  expect(bulkSkipItems()).toEqual([])
  await confirmSheet('habits.autoSkipParentTitle', 'habits.autoSkipParentConfirm')
  await settle(client)
  expect(bulkSkipItems()).toEqual([[{ habitId: PARENT, date: TODAY, skipId: expect.any(String) }]])
  noDialog('habits.autoSkipParentTitle')
})

it.each(['child-incomplete', 'parent-logged', 'one-time-postponed', 'recurring-postponed'] as const)('sends no bulk log or skip when a refetch closes the prompt (%s)', async (mode) => {
  const postponed = mode.endsWith('postponed')
  const frequencyUnit = mode === 'one-time-postponed' ? null : 'Day'
  const seed = (next: boolean) => [makeRoot(PARENT, { frequencyUnit, ...(postponed ? { dueDate: next ? TOMORROW : TODAY, scheduledDates: [], instances: [] } : {}), ...(next && mode === 'parent-logged' ? doneOn() : {}), hasSubHabits: true, children: [makeChild(CHILD, next && mode === 'child-incomplete' ? {} : doneOn())] })]
  server.habits = seed(false)
  const { client, ref } = await renderHabitList()
  await act(async () => { ref.current?.checkAndPromptParentLog(CHILD) })
  await findPromptDialog('habits.autoLogParentTitle')
  server.habits = seed(true)
  await act(async () => { await client.refetchQueries({ queryKey: habitKeys.lists() }); await new Promise((resolve) => setTimeout(resolve, 0)) })
  await waitFor(() => noDialog('habits.autoLogParentTitle'))
  await settle(client)
  expect(bulkSkipItems()).toEqual([])
  expect(bulkLogItems()).toEqual([])
})

const parentPair = (dates: string[]) => [makeRoot(PARENT, { hasSubHabits: true, scheduledDates: dates, instances: dates.map((date) => ({ date, status: 'Pending' as const, logId: null })), children: [makeChild(CHILD, { scheduledDates: dates }), makeChild(SECOND, { scheduledDates: dates })] })]
it.each([
  ['an unmarked parent after bulk actions on the viewed historical date', YESTERDAY, [['log', CHILD], ['skip', SECOND]]],
  ['a parent after a mixed bulk log and skip', TODAY, [['log', CHILD], ['skip', SECOND]]],
  ['a parent after two bulk skips of its children', TODAY, [['skip', CHILD], ['skip', SECOND]]],
] as const)('writes no %s', async (_label, date, modes) => {
  server.habits = parentPair([date])
  const { client, ref } = await renderHabitList(dayOf(date))
  for (const [mode, id] of modes) await act(async () => { ref.current?.settleBulkHabitResolutions([{ habitId: id, mode }], date); await Promise.resolve() })
  await settle(client)
  expect(parentWrites(PARENT)).toEqual([])
  expect(bulkSkipItems()).toEqual([])
  expect(bulkLogItems()).toEqual([])
})
it.each(['log', 'skip'] as const)('does not apply a delayed bulk %s result to the newly viewed date', async (mode) => {
  server.habits = parentPair([YESTERDAY, TODAY])
  const { client, ref, rerenderList } = await renderHabitList(dayOf(YESTERDAY))
  rerenderList(dayOf(TODAY))
  await settle(client)
  act(() => { ref.current?.settleBulkHabitResolutions([{ habitId: CHILD, mode }], YESTERDAY) })
  expect(document.querySelector(`[data-habit-id="${CHILD}"] [data-habit-row-control="check"] [data-habit-check]`)?.getAttribute('data-status')).toBe('empty')
  await settle(client)
  expect(parentWrites(PARENT)).toEqual([])
  expect(parentWrites(CHILD)).toEqual([])
})
it('does not reuse a confirmed resolution after the viewed date changes', async () => {
  server.habits = parentPair([YESTERDAY, TODAY])
  const { client, ref, rerenderList } = await renderHabitList(dayOf(YESTERDAY))
  await act(async () => { ref.current?.settleBulkHabitResolutions([{ habitId: CHILD, mode: 'log' }], YESTERDAY); await Promise.resolve() })
  rerenderList(dayOf(TODAY))
  await act(async () => { ref.current?.settleBulkHabitResolutions([{ habitId: SECOND, mode: 'log' }], TODAY); await Promise.resolve() })
  await settle(client)
  expect(parentWrites(PARENT)).toEqual([])
  expect(bulkLogItems()).toEqual([])
})
it('does not settle a parent when a delayed child result arrives after account midnight', async () => {
  server.profile = { ...server.profile, timeZone: 'Pacific/Honolulu' }
  vi.setSystemTime(new Date('2026-09-20T09:59:00Z'))
  server.habits = parentPair([TODAY])
  const { client, ref } = await renderHabitList({ selectedDate: new Date(`${TODAY}T00:00:00`) })
  await act(async () => { ref.current?.settleBulkHabitResolutions([{ habitId: CHILD, mode: 'skip' }], TODAY); await Promise.resolve() })
  expect(skipCalls(PARENT)).toEqual([])
  vi.setSystemTime(new Date('2026-09-20T10:01:00Z'))
  await act(async () => { ref.current?.settleBulkHabitResolutions([{ habitId: SECOND, mode: 'skip' }], TODAY); await Promise.resolve() })
  await settle(client)
  expect(skipCalls(PARENT)).toEqual([])
  expect(bulkSkipItems()).toEqual([])
})

it.each(['date-changed', 'account-changed'] as const)('does not settle a parent when a row skip resolves after the %s', async (change) => {
  const date = change === 'date-changed' ? YESTERDAY : TODAY
  server.habits = [makeRoot(PARENT, { hasSubHabits: true, scheduledDates: [YESTERDAY, TODAY], instances: [{ date, status: 'Pending', logId: null }], children: [makeChild(CHILD, { dueDate: date, scheduledDates: [YESTERDAY, TODAY] })] })]
  const release = holdSkips()
  const { client, rerenderList } = await renderHabitList(dayOf(date))
  await skipRow(CHILD)
  if (change === 'date-changed') act(() => { rerenderList(dayOf(TODAY)) })
  else setServerCookieAccount('account-b')
  await release()
  await settle(client)
  expect(skipCalls(CHILD).map((req) => (req.body as { date: string }).date)).toEqual([date])
  expect(bulkLogItems()).toEqual([])
  expect(bulkSkipItems()).toEqual([])
  noDialog('habits.autoLogParentTitle')
})
it('does not log a parent after undo restores its final skipped child', async () => {
  const original = [makeRoot(PARENT, { hasSubHabits: true, children: [makeChild(CHILD, { title: 'Pending child' }), makeChild(SECOND, { title: 'Logged child', ...doneOn() })] })]
  server.habits = original
  server.handleWrite = (req) => { if (req.path === API.habits.skip(CHILD)) server.habits = withoutChild(CHILD, original); if (req.path.endsWith('/undo')) server.habits = original; return undefined }
  const { client } = await renderHabitList({ view: 'all' })
  await skipRow(CHILD)
  await findPromptDialog('habits.autoLogParentTitle')
  await settle(client)
  await act(async () => { useAppToastStore.getState().triggerAction() })
  await settle(client)
  const { skipId } = skipHabitRequestSchema.parse(skipCalls(CHILD)[0]!.body)
  expect(apiCalls('POST', API.habits.undoSkip(CHILD, skipId!))).toHaveLength(1)
  await screen.findByRole('group', { name: 'Pending child' })
  await waitFor(() => noDialog('habits.autoLogParentTitle'))
  expect(bulkLogItems()).toEqual([])
  expect(parentWrites(PARENT)).toEqual([])
})
