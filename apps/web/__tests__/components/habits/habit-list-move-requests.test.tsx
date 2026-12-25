import { afterEach, beforeEach, expect, it } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryClient } from '@tanstack/react-query'
import { API, habitScheduleItemSchema, type HabitScheduleChild, type HabitScheduleItem } from '@orbit/shared'
import { resetAccountQueries } from '@orbit/shared/query'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { advanceAccountGeneration } from '@/lib/session-epoch'
import { apiCalls, clickRowMenuAction, renderHabitList, requests, server, setServerCookieAccount, settle, startHabitListApi, stopHabitListApi, unexpectedRequests, type RecordedRequest } from '@/__tests__/support/habit-list-api'

const [TODAY, YESTERDAY, TOMORROW] = ['2026-09-12', '2026-09-11', '2026-09-13'] as const
const todayOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending' as const, logId: null }] })
const matchesTodayRowSearch = (id: string) => [{ field: 'title' as const, value: id }]
const makeChild = (id: string, overrides: Partial<HabitScheduleChild> = {}): HabitScheduleChild => createMockHabitScheduleChild({ id, title: id, ...todayOn(), searchMatches: matchesTodayRowSearch(id), ...overrides })
const makeRoot = (id: string, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem => habitScheduleItemSchema.parse(createMockHabitScheduleItem({ id, title: id, ...todayOn(), hasSubHabits: Boolean(overrides.children?.length), searchMatches: matchesTodayRowSearch(id), ...overrides }))
const todayFilters = { dateFrom: TODAY, dateTo: TODAY, includeOverdue: true }
const reorderCalls = () => apiCalls('PUT', API.habits.reorder).map((req) => req.body)
const moveCalls = () => requests.filter((req) => req.method === 'PUT' && /^\/api\/habits\/[^/]+\/parent$/.test(req.path)).map((req) => ({ path: req.path, body: req.body }))
const fail500 = () => Response.json({ error: 'rejected' }, { status: 500 })
const moveDialog = () => screen.getByRole('dialog')
const confirmMove = () => fireEvent.click(screen.getByRole('button', { name: 'habits.moveParent.confirm' }))
const pickDestination = async (name: RegExp) => { const radio = await screen.findByRole('radio', { name }); fireEvent.click(radio); return radio }
const openMove = async (id: string) => { await clickRowMenuAction(id, 'habits.actions.moveUnder'); await waitForLazyContent() }
const inventoryLoading = () => screen.findByRole('progressbar', { name: 'common.loading' })
const moveStatus = () => moveDialog().querySelector('p[role="status"]')!
const forgetPreviousAccountContent = (client: QueryClient) => { void resetAccountQueries(client, 'signed-in'); advanceAccountGeneration() }
const closeMove = async () => { fireEvent.click(screen.getByRole('button', { name: 'common.back' })); await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()) }

function acceptWrites(onWrite?: (req: RecordedRequest) => Response | Promise<Response> | undefined) {
  const withPositions = <T extends HabitScheduleItem | HabitScheduleChild>(nodes: readonly T[], positions: ReadonlyMap<string, number>): T[] =>
    nodes.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position, children: withPositions(node.children, positions) }))
  server.handleWrite = (req) => {
    const custom = onWrite?.(req)
    if (custom) return custom
    if (req.method !== 'PUT') return undefined
    if (req.path === API.habits.reorder) {
      server.habits = withPositions(server.habits, new Map((req.body as { positions: { habitId: string; position: number }[] }).positions.map((p) => [p.habitId, p.position])))
      return new Response(null, { status: 204 })
    }
    return /^\/api\/habits\/[^/]+\/parent$/.test(req.path) ? new Response(null, { status: 204 }) : undefined
  }
}
function holdListReads() {
  const held: (() => void)[] = []
  server.handleRead = (req) => req.path === API.habits.list ? new Promise<Response>((resolve) => { held.push(() => resolve(Response.json({ items: server.habits, page: 1, pageSize: 200, totalCount: server.habits.length, totalPages: 1 }))) }) : undefined
  return async () => { server.handleRead = undefined; await act(async () => { for (const finish of held.splice(0)) finish() }) }
}
const seedMoveList = () => { server.habits = ['source', 'target'].map((id) => makeRoot(id)) }
const seedMoveInventory = () => {
  server.habits = [
    makeRoot('source', { children: [makeChild('hidden-descendant', { title: 'Hidden descendant' })] }),
    makeRoot('past', { title: 'Past destination', dueDate: YESTERDAY, scheduledDates: [] }),
    makeRoot('future', { title: 'Future page two', dueDate: TOMORROW, scheduledDates: [] }),
  ]
  server.general = [makeRoot('general', { title: 'General destination', isGeneral: true })]
}

beforeEach(() => startHabitListApi('2026-09-12T09:00:00.000Z'))
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

it('reads the Move inventory only after the row menu opens it, then writes nothing until confirmed', async () => {
  seedMoveList(); acceptWrites()
  const { client } = await renderHabitList()
  const readsBefore = apiCalls('GET', API.habits.list).length
  await openMove('source')
  expect(await screen.findByRole('radio', { name: /^target/ })).toBeInTheDocument()
  expect(apiCalls('GET', API.habits.list).length).toBeGreaterThan(readsBefore)
  await settle(client)
  expect(moveCalls()).toEqual([])
})
it.each(['close', 'account', 'unmount'] as const)('discards late Move work after %s', async (boundary) => {
  seedMoveList(); acceptWrites()
  const { client, unmount } = await renderHabitList()
  const release = holdListReads()
  await openMove('source')
  expect(await screen.findByRole('progressbar', { name: 'common.loading' })).toBeInTheDocument()
  if (boundary === 'close') fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
  else if (boundary === 'account') await act(async () => { advanceAccountGeneration() })
  else unmount()
  await release()
  if (boundary !== 'unmount') await settle(client)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(moveCalls()).toEqual([])
})
it('offers complete account destinations and writes the chosen far destination', async () => {
  seedMoveInventory(); acceptWrites()
  await renderHabitList({ filters: { ...todayFilters, search: 'source', isCompleted: false } })
  await openMove('source')
  const past = await screen.findByRole('radio', { name: /^Past destination/ })
  const future = screen.getByRole('radio', { name: /^Future page two/ })
  expect(past).not.toHaveAttribute('aria-disabled', 'true')
  expect(future).not.toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('radio', { name: /^Hidden descendant/ })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('radio', { name: /^General destination/ })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(past)
  expect(past).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(future)
  confirmMove()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(moveCalls()).toEqual([{ path: '/api/habits/source/parent', body: { parentId: 'future' } }])
})
it('moves one habit from its row menu and closes through the picker', async () => {
  seedMoveList(); acceptWrites()
  await renderHabitList()
  await openMove('source')
  const target = await pickDestination(/^target/)
  expect(screen.getByRole('radio', { name: /^source/ })).toHaveAttribute('aria-disabled', 'true')
  expect(target).toHaveAttribute('aria-checked', 'true')
  confirmMove()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(moveCalls()).toEqual([{ path: '/api/habits/source/parent', body: { parentId: 'target' } }])
})
it('refuses a Move write that the held account no longer owns', async () => {
  seedMoveList(); acceptWrites()
  await renderHabitList()
  await openMove('source')
  await pickDestination(/^target/)
  setServerCookieAccount('account-b')
  confirmMove()
  await waitFor(() => expect(moveStatus()).not.toBeEmptyDOMElement())
  expect(moveCalls()).toEqual([])
  expect(moveDialog()).toBeInTheDocument()
})
it('keeps the captured Move source after the view and the selection change', async () => {
  server.habits = ['source', 'replacement', 'target'].map((id) => makeRoot(id)); acceptWrites()
  const { rerenderList } = await renderHabitList({ filters: todayFilters })
  const release = holdListReads()
  await openMove('source')
  expect(await inventoryLoading()).toBeInTheDocument()
  rerenderList({ view: 'all', selectedDate: new Date(TOMORROW), filters: { search: 'replacement', tagIds: ['other'], page: 4 }, isSelectMode: true, selectedHabitIds: new Set(['replacement']) })
  await release()
  await pickDestination(/^target/)
  confirmMove()
  await waitFor(() => expect(moveCalls()).toHaveLength(1))
  expect(moveCalls()).toEqual([{ path: '/api/habits/source/parent', body: { parentId: 'target' } }])
})
it('keeps a reopened Move intent for the second habit after the first closed', async () => {
  server.habits = ['source', 'replacement', 'target'].map((id) => makeRoot(id)); acceptWrites()
  await renderHabitList()
  const release = holdListReads()
  await openMove('source')
  expect(await inventoryLoading()).toBeInTheDocument()
  await closeMove()
  await openMove('replacement')
  await release()
  await pickDestination(/^target/)
  confirmMove()
  await waitFor(() => expect(moveCalls()).toHaveLength(1))
  expect(moveCalls()).toEqual([{ path: '/api/habits/replacement/parent', body: { parentId: 'target' } }])
})
it.each(['ready', 'error'] as const)('keeps the open Move operation across a list reload that ends %s and sends one write', async (outcome) => {
  server.habits = ['source', 'target', ...Array.from({ length: 9 }, (_, index) => `other-${index}`)].map((id) => makeRoot(id))
  let release = () => {}
  acceptWrites((req) => req.method === 'PUT' && req.path.endsWith('/parent') ? new Promise<Response>((resolve) => { release = () => resolve(new Response(null, { status: 204 })) }) : undefined)
  const { client, rerenderList } = await renderHabitList({ filters: { dateFrom: TODAY } })
  await openMove('source')
  await pickDestination(/^target/)
  fireEvent.change(screen.getByRole('textbox', { name: 'habits.moveParent.searchQuestion' }), { target: { value: 'targ' } })
  confirmMove()
  await waitFor(() => expect(moveCalls()).toHaveLength(1))
  const readsBefore = apiCalls('GET', API.habits.list).length
  if (outcome === 'error') server.handleRead = (req) => req.path === API.habits.list ? Response.json({ error: 'rejected' }, { status: 429, headers: { 'Retry-After': '3600' } }) : undefined
  rerenderList({ filters: { dateFrom: TOMORROW } })
  await waitFor(() => expect(apiCalls('GET', API.habits.list).length).toBeGreaterThan(readsBefore))
  await waitFor(() => expect(client.isFetching()).toBe(0))
  if (outcome === 'error') expect(await screen.findByText('habits.loadError')).toBeInTheDocument()
  expect(moveDialog()).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'habits.moveParent.searchQuestion' })).toHaveValue('targ')
  await act(async () => { release() })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(moveCalls()).toHaveLength(1)
})
it('ignores a late failure of the old account write once another Move is open', async () => {
  server.habits = ['source', 'replacement', 'target'].map((id) => makeRoot(id))
  let fail = () => {}
  acceptWrites((req) => req.method === 'PUT' && req.path.endsWith('/parent') ? new Promise<Response>((resolve) => { fail = () => resolve(fail500()) }) : undefined)
  const { client } = await renderHabitList({ filters: {} })
  await openMove('source')
  await pickDestination(/^target/)
  confirmMove()
  await waitFor(() => expect(moveCalls()).toHaveLength(1))
  await act(async () => { forgetPreviousAccountContent(client) })
  await settle(client)
  await openMove('replacement')
  await pickDestination(/^target/)
  await act(async () => { fail() })
  await settle(client)
  expect(moveDialog()).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /^target/ })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByRole('button', { name: 'habits.moveParent.confirm' })).toBeEnabled()
  expect(moveStatus()).toBeEmptyDOMElement()
  expect(moveCalls()).toHaveLength(1)
})

const bodies = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLButtonElement>('[data-habit-row-body]'))
const altKey = (direction: 'ArrowUp' | 'ArrowDown') => userEvent.setup().keyboard(`{Alt>}{${direction}}{/Alt}`)
const positionsOf = (...ids: string[]) => ids.map((habitId, position) => ({ habitId, position }))
const announced = (key: 'reorderMoved' | 'reorderBoundary', params: { title: string; position: number; total: number }) => `habits.${key}(${JSON.stringify(params)})`
function seedKeyboardList() {
  const children = [0, 1].map((position) => makeChild(`child-${position}`, { title: `Child ${position}`, position }))
  server.habits = [makeRoot('first', { title: 'Ler um livro', position: 0 }), makeRoot('second', { title: 'Caminhar', position: 1 }), makeRoot('parent', { title: 'Rotina', position: 2, children })]
  acceptWrites()
}

it.each(['{Enter}', ' '])('keeps ring, menu, body and disclosure activation with "%s" from reordering', async (key) => {
  const user = userEvent.setup()
  seedKeyboardList()
  const { client, container } = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters })
  const press = async (element: HTMLElement) => { element.focus(); expect(element).toHaveFocus(); await user.keyboard(key) }
  const inRow = (id: string, selector: string) => container.querySelector<HTMLElement>(`[data-habit-id="${id}"] ${selector}`.trim())!
  await press(inRow('second', '[data-habit-row-control="menu"]'))
  await waitForLazyContent()
  expect(await screen.findByRole('menuitem', { name: 'habits.actions.moveUnder' })).toBeInTheDocument()
  await user.keyboard('{Escape}')
  await press(bodies(container)[1]!)
  const disclosure = within(inRow('parent', '')).getByRole('button', { name: 'common.collapse' })
  await press(disclosure)
  expect(disclosure).toHaveAttribute('aria-expanded', 'false')
  await press(inRow('first', '[data-habit-row-control="check"]'))
  await waitFor(() => expect(apiCalls('POST', '/api/habits/first/log')).toHaveLength(1))
  await settle(client)
  expect(reorderCalls()).toEqual([])
})
it('moves a sibling down, announces it, and repeats the boundary announcement', async () => {
  seedKeyboardList()
  const { client, container, rerenderList } = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters })
  const first = bodies(container)[0]!
  first.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('second', 'first', 'parent') }])
  expect(container).toHaveTextContent(announced('reorderMoved', { title: 'Ler um livro', position: 2, total: 3 }))
  rerenderList()
  const top = bodies(container)[0]!
  top.focus()
  await altKey('ArrowUp')
  const boundary = announced('reorderBoundary', { title: 'Caminhar', position: 1, total: 3 })
  expect(container).toHaveTextContent(boundary)
  const previousRegion = Array.from(container.querySelectorAll('[role="status"]')).find((region) => region.textContent === boundary)!
  await altKey('ArrowUp')
  expect(previousRegion).toBeEmptyDOMElement()
  expect(container).toHaveTextContent(boundary)
  expect(top).toHaveFocus()
  await settle(client)
  expect(reorderCalls()).toHaveLength(1)
})
it('retains grandchild depth through a keyboard reorder', async () => {
  const [first, second] = [0, 1].map((position) => makeChild(['first', 'second'][position]!, { title: ['First', 'Second'][position]!, position }))
  server.habits = [makeRoot('parent', { title: 'Parent', children: [makeChild('branch', { title: 'Branch', hasSubHabits: true, children: [first!, second!] })] })]
  acceptWrites()
  const { client, container } = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters, showCompleted: true })
  const row = container.querySelector('[data-habit-title="First"]')!
  expect(row).toHaveAttribute('data-depth', '2')
  const body = row.querySelector<HTMLButtonElement>('[data-habit-row-body]')!
  body.focus()
  fireEvent.keyDown(body, { key: 'ArrowDown', altKey: true })
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('second', 'first') }])
  expect(row).toHaveAttribute('data-depth', '2')
  expect(body).toHaveFocus()
})
const hiddenSiblingCases = (['roots', 'children'] as const).flatMap((surface) => (['another day', 'completed', 'search'] as const).map((hiddenReason) => ({ surface, hiddenReason })))
async function renderSiblings(surface: 'roots' | 'children', hiddenReason: 'another day' | 'completed' | 'search', storedOrder: string[]) {
  const visible = storedOrder.filter((id) => !id.startsWith('hidden')).length
  const props = (id: string, position: number) => ({ title: id, position, ...todayOn(id.startsWith('hidden') && hiddenReason === 'another day' ? TOMORROW : TODAY), isCompleted: id.startsWith('hidden') && hiddenReason === 'completed', searchMatches: id.startsWith('hidden') && hiddenReason === 'search' ? [] : matchesTodayRowSearch(id) })
  server.habits = surface === 'children' ? [makeRoot('parent', { title: 'Parent', children: storedOrder.map((id, position) => makeChild(id, props(id, position))) })] : storedOrder.map((id, position) => makeRoot(id, props(id, position)))
  acceptWrites()
  const view = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters, showCompleted: false })
  expect(bodies(view.container)).toHaveLength(visible + (surface === 'roots' ? 0 : 1))
  expect(within(view.container).queryByText('hidden-one')).not.toBeInTheDocument()
  return view
}
it.each(hiddenSiblingCases)('moves down past a visible neighbour in $surface with $hiddenReason siblings', async ({ surface, hiddenReason }) => {
  const { client, container } = await renderSiblings(surface, hiddenReason, ['first', 'hidden-one', 'hidden-two', 'second'])
  const list = bodies(container)
  list[surface === 'roots' ? 0 : 1]!.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('hidden-one', 'hidden-two', 'second', 'first') }])
  expect(container).toHaveTextContent(announced('reorderMoved', { title: 'first', position: 2, total: 2 }))
})
it.each(hiddenSiblingCases)('moves up past a visible neighbour in $surface with $hiddenReason siblings', async ({ surface, hiddenReason }) => {
  const { client, container } = await renderSiblings(surface, hiddenReason, ['first', 'hidden-one', 'hidden-two', 'second'])
  bodies(container).at(-1)!.focus()
  await altKey('ArrowUp')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('second', 'first', 'hidden-one', 'hidden-two') }])
  expect(container).toHaveTextContent(announced('reorderMoved', { title: 'second', position: 1, total: 2 }))
})
it.each(hiddenSiblingCases)('announces visible boundaries in $surface with $hiddenReason siblings', async ({ surface, hiddenReason }) => {
  const { client, container } = await renderSiblings(surface, hiddenReason, ['hidden-one', 'first', 'second', 'hidden-two'])
  const list = bodies(container)
  list[surface === 'roots' ? 0 : 1]!.focus()
  await altKey('ArrowUp')
  expect(container).toHaveTextContent(announced('reorderBoundary', { title: 'first', position: 1, total: 2 }))
  list.at(-1)!.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(container).toHaveTextContent(announced('reorderBoundary', { title: 'second', position: 2, total: 2 }))
  expect(reorderCalls()).toEqual([])
})
it.each(['roots', 'children'] as const)('lands immediately after the visible neighbour in %s', async (surface) => {
  const { client, container } = await renderSiblings(surface, 'another day', ['first', 'hidden-one', 'second', 'hidden-two', 'third'])
  bodies(container)[surface === 'roots' ? 0 : 1]!.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('hidden-one', 'second', 'first', 'hidden-two', 'third') }])
  expect(container).toHaveTextContent(announced('reorderMoved', { title: 'first', position: 2, total: 3 }))
})
it('moves inline children only among their own siblings', async () => {
  seedKeyboardList()
  const { client, container } = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters })
  bodies(container)[3]!.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('child-1', 'child-0') }])
  expect(screen.getByText(announced('reorderMoved', { title: 'Child 0', position: 2, total: 2 }))).toBeInTheDocument()
})
it.each([
  ['roots', null, false], ['roots', 0, false], ['children', null, false], ['children', 0, false],
  ['roots', null, true], ['roots', 0, true], ['children', null, true], ['children', 0, true],
] as const)('matches rendered %s order for tied positions %s and creation ties %s from the API producer', async (scope, position, creationTied) => {
  const created = creationTied ? ['2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z', '2026-09-01T00:00:00Z'] : ['2026-09-02T00:00:00Z', '2026-09-03T00:00:00Z', '2026-09-01T00:00:00Z']
  const entries = ['newer', 'latest', 'older'].map((id, index) => ({ id, title: id[0]!.toUpperCase() + id.slice(1), createdAtUtc: created[index]!, position }))
  if (creationTied) entries.unshift(entries.pop()!)
  server.habits = scope === 'roots' ? entries.map((entry) => makeRoot(entry.id, entry)) : [makeRoot('parent', { children: entries.map((entry) => makeChild(entry.id, entry)) })]
  acceptWrites()
  const { client, container } = await renderHabitList({ view: 'today', searchQuery: 'title', filters: todayFilters })
  const list = bodies(container).filter((body) => ['Older', 'Newer', 'Latest'].some((title) => body.textContent.includes(title)))
  expect(list.map((body) => body.textContent)).toEqual([expect.stringContaining('Older'), expect.stringContaining('Newer'), expect.stringContaining('Latest')])
  list[0]!.focus()
  await altKey('ArrowDown')
  await settle(client)
  expect(reorderCalls()).toEqual([{ positions: positionsOf('newer', 'older', 'latest') }])
  expect(screen.getByText(announced('reorderMoved', { title: 'Older', position: 2, total: 3 }))).toBeInTheDocument()
  expect(list[0]).toHaveFocus()
})
