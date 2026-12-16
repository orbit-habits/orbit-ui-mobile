import { renderHabitDetail, requests, server, settle, startHabitDetailApi, stopHabitDetailApi, unexpectedRequests, writeRequests } from '@/__tests__/support/habit-detail-api'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { controlName, renderedText } from '@/__tests__/support/react-test-renderer'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { PillButton } from '@/components/ui/pill-button'

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }))
vi.mock('expo-router', () => ({ useRouter: () => router, useIsFocused: () => true, useFocusEffect: () => {} }))

const CHECKLIST_PROMPT = 'habits.checklistCompleteTitle'
const DELETE_PROMPT = 'habits.deleteConfirmTitle'
const CHECKLIST_PUT = { method: 'PUT', path: '/api/habits/habit-1/checklist', body: { checklistItems: [{ text: 'First', isChecked: true }] } }
const logRequest = (date: string) => ({ method: 'POST', path: '/api/habits/habit-1/log', body: { date } })
const deleteRequest = (habitId: string) => ({ method: 'DELETE', path: `/api/habits/${habitId}`, body: null })

const writes = { checklistStatus: 204, deleteStatus: 204, heldLog: null as Promise<void> | null }

const controls = (root: ReactTestInstance, label: string) =>
  root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && controlName(node) === label)
const deleteRow = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && renderedText(node).includes('habits.detail.delete'))[0]
const childRows = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => node.props.testID === 'detail-children')[0]?.findAll((node) => String(node.type) === 'View' && node.props.testID === 'habit-row') ?? []
const sheetOpen = (tree: ReactTestRenderer, title: string) =>
  tree.root.findAllByType(ConfirmSheet).some((sheet) => sheet.props.title === title && sheet.props.open === true)

async function press(control: ReactTestInstance | undefined) {
  expect(control).toBeDefined()
  await act(() => { (control!.props.onPress as () => void)() })
}

async function confirm(tree: ReactTestRenderer, label: string) {
  const button = tree.root.findAllByType(PillButton).find((node) => node.props.children === label)
  expect(button).toBeDefined()
  await act(() => { (button!.props.onClick as () => void)() })
}

function withoutChild<T extends { children: { id: string }[] }>(item: T, id: string): T {
  return { ...item, children: item.children.filter((child) => child.id !== id) }
}

function stubWriteRoutes(): void {
  const harnessFetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (method === 'PUT' && path === '/api/habits/habit-1/checklist') {
      requests.push({ method, path, body })
      if (writes.checklistStatus >= 400) return Promise.resolve(Response.json({ error: 'Checklist failed' }, { status: writes.checklistStatus }))
      server.detail = { ...server.detail, checklistItems: body.checklistItems }
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    if (method === 'DELETE' && path.startsWith('/api/habits/')) {
      requests.push({ method, path, body })
      if (writes.deleteStatus >= 400) return Promise.resolve(Response.json({ error: 'Delete failed' }, { status: writes.deleteStatus }))
      const id = path.split('/').pop()!
      server.detail = withoutChild(server.detail, id)
      server.dated = server.dated.map((item) => withoutChild(item, id))
      return Promise.resolve(new Response(null, { status: 204 }))
    }
    const response = harnessFetch(input, init)
    return method === 'POST' && writes.heldLog ? writes.heldLog.then(() => response) : response
  })
}

beforeEach(async () => {
  await startHabitDetailApi('2026-08-29T12:00:00Z')
  Object.assign(writes, { checklistStatus: 204, deleteStatus: 204, heldLog: null })
  server.detail = { ...server.detail, checklistItems: [{ text: 'First', isChecked: false }] }
  router.replace.mockClear()
  stubWriteRoutes()
})

afterEach(async () => {
  await stopHabitDetailApi()
  expect(unexpectedRequests).toEqual([])
})

it('saves the last checklist item, logs on confirm and closes the prompt before the log settles', async () => {
  let releaseLog!: () => void
  writes.heldLog = new Promise((resolve) => { releaseLog = resolve })
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(controls(tree.root, 'First')[0])
  await settle(client)
  expect(writeRequests()).toEqual([CHECKLIST_PUT])
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(true)

  await confirm(tree, 'habits.checklistCompleteConfirm')
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  expect(client.isMutating()).toBe(1)
  expect(writeRequests()).toEqual([CHECKLIST_PUT, logRequest('2026-08-28')])
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(false)

  releaseLog()
  await settle(client)
  expect(writeRequests()).toEqual([CHECKLIST_PUT, logRequest('2026-08-28')])
})

it('replaces the checklist prompt with the unusual-date prompt and sends no log', async () => {
  server.detail = { ...server.detail, createdAtUtc: '2026-08-28T12:00:00Z' }
  server.dated = server.dated.map((item) => ({ ...item, createdAtUtc: '2026-08-28T12:00:00Z' }))
  const { tree, client } = await renderHabitDetail({ date: '2026-08-27' })
  await press(controls(tree.root, 'First')[0])
  await settle(client)
  await confirm(tree, 'habits.checklistCompleteConfirm')
  await settle(client)
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(false)
  expect(sheetOpen(tree, 'habits.detail.logDateConfirmTitle')).toBe(true)
  expect(writeRequests()).toEqual([CHECKLIST_PUT])
})

it('shows the checklist error toast and offers no log after a failed checklist save', async () => {
  writes.checklistStatus = 500
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(controls(tree.root, 'First')[0])
  await settle(client)
  expect(writeRequests()).toEqual([CHECKLIST_PUT])
  expect(renderedText(tree.root)).toContain('habits.detail.checklistError')
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(false)
})

it('saves a checklist edit on a read-only old day and sends no log', async () => {
  const { tree, client } = await renderHabitDetail({ date: '2026-08-19' })
  expect(renderedText(tree.root)).toContain('habits.todayBoundary.readOnly')
  await press(controls(tree.root, 'First')[0])
  await settle(client)
  expect(writeRequests()).toEqual([CHECKLIST_PUT])
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(false)
})

it('sends no log when the checklist prompt is confirmed after account midnight', async () => {
  vi.setSystemTime(new Date('2026-08-30T09:59:59Z'))
  server.profile = { ...server.profile, timeZone: 'Pacific/Kiritimati' }
  const { tree, client } = await renderHabitDetail({ date: '2026-08-23' })
  await press(controls(tree.root, 'First')[0])
  await settle(client)
  expect(sheetOpen(tree, CHECKLIST_PROMPT)).toBe(true)

  vi.setSystemTime(new Date('2026-08-30T10:00:01Z'))
  await confirm(tree, 'habits.checklistCompleteConfirm')
  await settle(client)
  expect(writeRequests()).toEqual([CHECKLIST_PUT])
})

it('deletes a sub habit and stays on the parent detail', async () => {
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  expect(childRows(tree)).toHaveLength(1)
  await press(controls(childRows(tree)[0]!, 'habits.actions.more')[0])
  await press(tree.root.findAll((node) => node.props.accessibilityRole === 'menuitem' && typeof node.props.onPress === 'function' && renderedText(node).includes('habits.actions.delete'))[0])
  expect(sheetOpen(tree, DELETE_PROMPT)).toBe(true)

  await confirm(tree, 'habits.deleteHabit')
  await settle(client)
  expect(writeRequests()).toEqual([deleteRequest('child-1')])
  expect(sheetOpen(tree, DELETE_PROMPT)).toBe(false)
  expect(childRows(tree)).toHaveLength(0)
  expect(router.replace).not.toHaveBeenCalled()
})

it('deletes the habit and returns to Today on the selected day', async () => {
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(deleteRow(tree))
  await confirm(tree, 'habits.deleteHabit')
  await settle(client)
  expect(writeRequests()).toEqual([deleteRequest('habit-1')])
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/(tabs)', params: { date: '2026-08-28' } })
})

it('shows the delete error toast and stays on the detail after a failed delete', async () => {
  writes.deleteStatus = 500
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(deleteRow(tree))
  await confirm(tree, 'habits.deleteHabit')
  await settle(client)
  expect(writeRequests()).toEqual([deleteRequest('habit-1')])
  expect(renderedText(tree.root)).toContain('habits.detail.deleteError')
  expect(sheetOpen(tree, DELETE_PROMPT)).toBe(true)
  expect(router.replace).not.toHaveBeenCalled()
})
