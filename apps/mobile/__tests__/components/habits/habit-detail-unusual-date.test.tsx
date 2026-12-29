import { newHabitDetailClient, renderHabitDetail, server, settle, startHabitDetailApi, stopHabitDetailApi, unexpectedRequests, writeRequests } from '@/__tests__/support/habit-detail-api'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { makeHabitDetail, makeHabitScheduleItem } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { controlName, renderedText } from '@/__tests__/support/react-test-renderer'
import { PillButton } from '@/components/ui/pill-button'

vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }), useIsFocused: () => true, useFocusEffect: () => {} }))

const LOG = 'habits.logHabit'
const UNLOG = 'habits.detail.undoLog'
const CONFIRM_LOG = 'habits.detail.logDateConfirmLog'
const CONFIRM_UNLOG = 'habits.detail.logDateConfirmUnlog'
const UNAVAILABLE = 'habits.detail.logDateUnavailable'

const controls = (root: ReactTestInstance, label: string) =>
  root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && controlName(node) === label)
const childRow = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => node.props.testID === 'detail-children')[0]!.findAll((node) => String(node.type) === 'View' && node.props.testID === 'detail-child-row')[0]!
const childCheck = (tree: ReactTestRenderer) =>
  childRow(tree).findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox' && typeof node.props.onPress === 'function')[0]!
const action = (tree: ReactTestRenderer, label: string) => tree.root.findAllByType(PillButton).filter((button) => button.props.children === label)
const logRequest = (habitId: string, date: string) => ({ method: 'POST', path: `/api/habits/${habitId}/log`, body: { date } })

async function press(control: ReactTestInstance) {
  await act(() => { (control.props.onPress as () => void)() })
}

async function click(button: ReactTestInstance) {
  await act(() => { (button.props.onClick as () => void)() })
}

function scheduleWithChild(child: Partial<HabitScheduleItem['children'][number]>, overrides: Partial<HabitScheduleItem> = {}): HabitScheduleItem {
  const item = makeHabitScheduleItem(overrides)
  return { ...item, children: [{ ...item.children[0]!, ...child }] }
}

const doneOn = (date: string) => ({ scheduledDates: [date], isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: 'child-log' }] })

beforeEach(() => startHabitDetailApi('2026-08-29T12:00:00Z'))

afterEach(async () => {
  await stopHabitDetailApi()
  expect(unexpectedRequests).toEqual([])
})

it('asks before logging a date before the habit existed, then logs that date', async () => {
  server.detail = { ...makeHabitDetail(), createdAtUtc: '2026-08-28T12:00:00Z' }
  const { tree, client } = await renderHabitDetail({ date: '2026-08-27' })
  await press(controls(tree.root, LOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(action(tree, CONFIRM_LOG)).toHaveLength(1)
  expect(renderedText(tree.root)).toContain('habits.detail.logDateQuestion:{"name":"Read","date":"August 27, 2026"}')
  await click(action(tree, CONFIRM_LOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('habit-1', '2026-08-27')])
})

it('names the undo action when confirming an unusual unlog date', async () => {
  server.detail = { ...makeHabitDetail(), createdAtUtc: '2026-08-28T12:00:00Z' }
  server.logs = [{ id: 'selected', date: '2026-08-27', value: 1, createdAtUtc: '2026-08-27T12:00:00Z' }]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-27' })
  await press(controls(tree.root, UNLOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(action(tree, CONFIRM_UNLOG)).toHaveLength(1)
  expect(action(tree, CONFIRM_LOG)).toHaveLength(0)
  const text = renderedText(tree.root)
  expect(text).toContain('habits.detail.logDateUnlogQuestion:{"name":"Read","date":"August 27, 2026"}')
})

it('confirms a child date when its creation time is unavailable from the schedule', async () => {
  server.dated = [makeHabitScheduleItem({ createdAtUtc: '2026-08-01T12:00:00Z' })]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(childCheck(tree))
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(renderedText(tree.root)).toContain('August 28, 2026')
  await click(action(tree, CONFIRM_LOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('child-1', '2026-08-28')])
})

it('blocks a child date before its own creation despite an earlier parent and due date', async () => {
  server.dated = [scheduleWithChild({ createdAtUtc: '2026-08-29T08:00:00Z' }, { createdAtUtc: '2026-08-01T12:00:00Z' })]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(childCheck(tree))
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(action(tree, CONFIRM_LOG)).toHaveLength(0)
  expect(renderedText(tree.root)).toContain(UNAVAILABLE)
})

it.each([['child-1', 'habit-1'], ['grandchild-1', 'child-1']])('blocks a direct %s detail log before its own creation', async (id, parentId) => {
  server.detail = { ...makeHabitDetail(), id, createdAtUtc: '2026-08-29T08:00:00Z', children: [] }
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28', parentId })
  expect(renderedText(tree.root)).not.toContain(UNAVAILABLE)
  await press(controls(tree.root, LOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(action(tree, CONFIRM_LOG)).toHaveLength(0)
  expect(renderedText(tree.root)).toContain(UNAVAILABLE)
})

const precreationDone = () => scheduleWithChild({ ...doneOn('2026-08-28'), createdAtUtc: '2026-08-29T08:00:00Z' })

it('unlogs a previously saved child date before its own creation after a permanent confirmation', async () => {
  server.dated = [precreationDone()]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(childCheck(tree))
  await settle(client)
  expect(writeRequests()).toEqual([])
  expect(action(tree, CONFIRM_UNLOG)).toHaveLength(1)
  expect(renderedText(tree.root)).toContain('habits.detail.logDateConfirmPermanentUnlogMessage')
  await click(action(tree, CONFIRM_UNLOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('child-1', '2026-08-28')])
  expect(renderedText(tree.root)).not.toContain(UNAVAILABLE)
})

it('keeps a precreation child log when permanent removal is canceled', async () => {
  server.dated = [precreationDone()]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(childCheck(tree))
  await settle(client)
  await press(tree.root.findAll((node) => node.props.accessibilityLabel === 'attempt-dismiss' && typeof node.props.onPress === 'function')[0]!)
  await settle(client)
  expect(action(tree, CONFIRM_UNLOG)).toHaveLength(0)
  expect(writeRequests()).toEqual([])
  await press(childCheck(tree))
  await settle(client)
  expect(action(tree, CONFIRM_UNLOG)).toHaveLength(1)
  expect(renderedText(tree.root)).toContain('habits.detail.logDateConfirmPermanentUnlogMessage')
  expect(writeRequests()).toEqual([])
})

it('logs a child date after its own creation without confirmation', async () => {
  server.dated = [scheduleWithChild({ createdAtUtc: '2026-08-27T08:00:00Z' }, { createdAtUtc: '2026-08-01T12:00:00Z' })]
  const client = newHabitDetailClient()
  const { tree } = await renderHabitDetail({ date: '2026-08-28', client })
  await press(childCheck(tree))
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('child-1', '2026-08-28')])
  expect(action(tree, CONFIRM_LOG)).toHaveLength(0)
  expect(renderedText(tree.root)).not.toContain(UNAVAILABLE)
})
