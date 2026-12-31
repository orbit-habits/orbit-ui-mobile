import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { API, type HabitScheduleItem } from '@orbit/shared'
import { createMockHabitScheduleChild, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { createHabitViewItems, createHabitViewScheduleItems } from '@orbit/shared/__tests__/habit-view-fixtures'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { personalText } from '@/__tests__/support/personal-text'
import { createQueryClient } from '@/lib/query-client'
import { useUIStore } from '@/stores/ui-store'
import { apiCalls, clickRowMenuAction, confirmSheet, findPromptDialog, holdSheetExit, renderHabitList, requests, server, setServerCookieAccount, settle, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'

const [TODAY, TOMORROW] = ['2026-09-12', '2026-09-13'] as const
const pendingOn = (date: string = TODAY) => ({ dueDate: date, scheduledDates: [date], instances: [{ date, status: 'Pending' as const, logId: null }] })
const makeRoot = (id: string, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem => createMockHabitScheduleItem({ id, title: id, ...pendingOn(), hasSubHabits: Boolean(overrides.children?.length), ...overrides })
const writes = () => requests.filter((req) => req.method !== 'GET').map((req) => `${req.method} ${req.path}`)
const promptDelete = async (id: string) => { await clickRowMenuAction(id, 'habits.actions.delete'); return findPromptDialog('habits.deleteConfirmTitle') }
const promptDuplicate = async (id: string) => { await clickRowMenuAction(id, 'habits.actions.duplicate'); return findPromptDialog('habits.duplicateConfirmTitle') }
const confirmDeleteSheet = () => confirmSheet('habits.deleteConfirmTitle', 'habits.deleteHabit')
const confirmDuplicateSheet = () => confirmSheet('habits.duplicateConfirmTitle', 'habits.duplicateConfirm')

function serveEdits(list: 'habits' | 'general' = 'habits') {
  server.handleWrite = (req) => {
    const [, id, action] = req.path.match(/^\/api\/habits\/([^/]+)(\/duplicate)?$/) ?? []
    const source = server[list].find((item) => item.id === id)
    if (!source) return undefined
    if (req.method === 'DELETE' && !action) server[list] = server[list].filter((item) => item !== source)
    else if (req.method === 'POST' && action) server[list] = [...server[list], { ...source, id: `${source.id}-copy`, title: `${source.title} copy` }]
    else return undefined
    return new Response(null, { status: 204 })
  }
}

beforeEach(() => startHabitListApi('2026-09-12T09:00:00.000Z'))
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

describe('delete', () => {
  it('asks first, names the sub-habits, then sends the delete of the parent', async () => {
    server.habits = [makeRoot('h-1', { title: 'Stretch', children: [createMockHabitScheduleChild({ id: 'h-2', title: 'Warm up', ...pendingOn() })] })]
    serveEdits()
    const { client } = await renderHabitList()
    const dialog = await promptDelete('h-1')
    expect(within(dialog).getByText('habits.deleteListConfirmMessage({"name":"Stretch","count":1})')).toBeInTheDocument()
    await settle(client)
    expect(writes()).toEqual([])
    await confirmDeleteSheet()
    await settle(client)
    expect(writes()).toEqual([`DELETE ${API.habits.delete('h-1')}`])
    await waitFor(() => expect(screen.queryByText(personalText('Stretch'))).toBeNull())
  })

  it('sends the delete of a future-day row before the confirmation sheet has left', async () => {
    server.habits = [makeRoot('future-delete', { title: 'Read', ...pendingOn(TOMORROW) })]
    const held: (() => void)[] = []
    server.handleWrite = (req) => req.method === 'DELETE' ? new Promise<Response>((resolve) => { held.push(() => { server.habits = []; resolve(new Response(null, { status: 204 })) }) }) : undefined
    const { client, container } = await renderHabitList({ filters: { dateFrom: TOMORROW, dateTo: TOMORROW, includeOverdue: true }, selectedDate: new Date(`${TOMORROW}T09:00:00Z`) })
    await promptDelete('future-delete')
    const exit = holdSheetExit()
    await confirmDeleteSheet()
    await waitFor(() => expect(apiCalls('DELETE', API.habits.delete('future-delete'))).toHaveLength(1))
    await waitFor(() => expect(container.querySelector('[data-habit-id="future-delete"]')).toBeNull())
    expect(screen.getByText('habits.deleteListConfirmMessage({"name":"Read","count":0})')).toBeInTheDocument()
    await exit.flush()
    expect(screen.queryByText('habits.deleteListConfirmMessage({"name":"Read","count":0})')).toBeNull()
    expect(document.activeElement).toBe(container.querySelector('[data-habit-list]'))
    await act(async () => { for (const finish of held.splice(0)) finish() })
    await settle(client)
  })

  it('shows busy delete actions and sends one delete while dismissal and deletion are pending', async () => {
    server.habits = [makeRoot('read', { title: 'Read' })]
    const held: (() => void)[] = []
    server.handleWrite = (req) => req.method === 'DELETE' ? new Promise<Response>((resolve) => { held.push(() => { server.habits = []; resolve(new Response(null, { status: 204 })) }) }) : undefined
    const { client } = await renderHabitList()
    const dialog = await promptDelete('read')
    const exit = holdSheetExit()
    await confirmDeleteSheet()
    const confirm = within(dialog).getByRole('button', { name: 'habits.deleteHabit', hidden: true })
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'common.cancel', hidden: true })).toBeDisabled()
    fireEvent.click(confirm)
    await waitFor(() => expect(held).toHaveLength(1))
    expect(writes()).toEqual([`DELETE ${API.habits.delete('read')}`])
    await exit.flush()
    await act(async () => { for (const finish of held.splice(0)) finish() })
    await settle(client)
  })
})

describe('duplicate', () => {
  it('asks first, then sends the duplicate and shows the copy', async () => {
    server.habits = [makeRoot('h-1', { title: 'Stretch' })]
    serveEdits()
    const { client } = await renderHabitList()
    await promptDuplicate('h-1')
    await settle(client)
    expect(writes()).toEqual([])
    await confirmDuplicateSheet()
    await settle(client)
    expect(writes()).toEqual([`POST ${API.habits.duplicate('h-1')}`])
    expect(await screen.findByText(personalText('Stretch copy'))).toBeInTheDocument()
  })
})

it.each(['all', 'general'] as const)('sends the duplicate and the delete of a row in %s', async (view) => {
  const [id, list] = view === 'all' ? ['overdue', 'habits'] as const : ['general', 'general'] as const
  server.habits = createHabitViewScheduleItems(TODAY)
  server.general = createHabitViewItems(TODAY, 'general')
  serveEdits(list)
  const { client } = await renderHabitList({ view, filters: view === 'general' ? { isGeneral: true } : {}, selectedDate: new Date('2000-01-01T12:00:00Z'), showCompleted: true })
  await promptDuplicate(id)
  await confirmDuplicateSheet()
  await settle(client)
  expect(writes()).toEqual([`POST ${API.habits.duplicate(id)}`])
  await promptDelete(id)
  await confirmDeleteSheet()
  await settle(client)
  expect(writes()).toEqual([`POST ${API.habits.duplicate(id)}`, `DELETE ${API.habits.delete(id)}`])
})

it.each([['delete', promptDelete, confirmDeleteSheet], ['duplicate', promptDuplicate, confirmDuplicateSheet]] as const)('sends no %s once the cookie holds another account', async (_kind, prompt, confirm) => {
  server.habits = [makeRoot('h-1', { title: 'Stretch' })]
  serveEdits()
  const { client } = await renderHabitList()
  await prompt('h-1')
  setServerCookieAccount('account-b')
  await confirm()
  await settle(client)
  expect(writes()).toEqual([])
})

it('reads both Move inventories again when the person retries a failed one', async () => {
  server.habits = [makeRoot('scheduled', { title: 'Scheduled target' })]
  server.general = [makeRoot('source', { isGeneral: true }), makeRoot('general-target', { title: 'General target', isGeneral: true })]
  const client = createQueryClient()
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } })
  const view = await renderHabitList({ filters: { dateFrom: TODAY, search: 'source' }, isSelectMode: true, selectedHabitIds: new Set(['source']), onBulkMove: vi.fn() }, { client })
  const api = globalThis.fetch
  const inventoryReads: string[] = []
  let generalFails = true
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    if (url.pathname !== API.habits.list) return api(input, init)
    const stream = url.searchParams.get('isGeneral') === 'true' ? 'general' : 'scheduled'
    inventoryReads.push(stream)
    return stream === 'general' && generalFails ? Promise.resolve(Response.json({ error: 'rejected' }, { status: 400 })) : api(input, init)
  })
  act(() => { view.ref.current!.openBulkMove() })
  await waitForLazyContent()
  expect(await screen.findByText('errors.fetchHabits')).toBeInTheDocument()
  expect(screen.queryByRole('radio')).toBeNull()
  await settle(view.client)
  inventoryReads.length = 0
  generalFails = false
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
  expect(await screen.findByRole('radio', { name: /^General target/ })).toBeInTheDocument()
  await settle(view.client)
  expect(inventoryReads.sort((left, right) => left.localeCompare(right))).toEqual(['general', 'scheduled'])
  expect(writes()).toEqual([])
})

it('clears the frequency filter from the empty frequency view', async () => {
  server.handleRead = (req) => req.path === API.habits.count ? Response.json({ count: 3 }) : undefined
  useUIStore.getState().setFilters({ frequencyUnit: 'Week' })
  await renderHabitList({ filters: { dateFrom: TODAY, dateTo: TODAY, includeOverdue: true, frequencyUnit: 'Week' } })
  expect(await screen.findByText('habits.filter.weekly')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'habits.filter.clear' }))
  expect(useUIStore.getState().activeFilters.frequencyUnit).toBeUndefined()
})
