import { newHabitDetailClient, renderHabitDetail, server, setOnline, settle, startHabitDetailApi, stopHabitDetailApi, unexpectedRequests, writeRequests } from '@/__tests__/support/habit-detail-api'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { makeHabitDetail, makeHabitScheduleItem, makeMonthlyChildDaySchedule } from '@orbit/shared/test-support/habit-detail-fixtures'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { controlName, renderedText } from '@/__tests__/support/react-test-renderer'
import { PillButton } from '@/components/ui/pill-button'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll as getQueuedMutations } from '@/lib/offline-queue'

vi.mock('expo-router', () => ({ useRootNavigationState: () => undefined, useRouter: () => ({ back: vi.fn(), push: vi.fn(), replace: vi.fn() }), useIsFocused: () => true, useFocusEffect: () => {} }))

const LOG = 'habits.logHabit'
const UNLOG = 'habits.detail.undoLog'

const controls = (root: ReactTestInstance, label: string) =>
  root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && controlName(node) === label)
const childRow = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => node.props.testID === 'detail-children')[0]!.findAll((node) => String(node.type) === 'View' && node.props.testID === 'detail-child-row')[0]!
const childCheck = (tree: ReactTestRenderer) =>
  childRow(tree).findAll((node) => typeof node.type === 'string' && node.props.accessibilityRole === 'checkbox' && typeof node.props.onPress === 'function')[0]!
const logRequest = (habitId: string, date: string) => ({ method: 'POST', path: `/api/habits/${habitId}/log`, body: { date } })

async function press(control: ReactTestInstance) {
  await act(() => { (control.props.onPress as () => void)() })
}

function scheduleWithChild(child: Partial<HabitScheduleItem['children'][number]>): HabitScheduleItem {
  const item = makeHabitScheduleItem()
  return { ...item, children: [{ ...item.children[0]!, ...child }] }
}

const doneOn = (date: string) => ({ scheduledDates: [date], isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: 'child-log' }] })
const generalDone = { isGeneral: true, isCompleted: true, frequencyUnit: null, frequencyQuantity: null, scheduledDates: [] }

beforeEach(() => startHabitDetailApi('2026-08-29T12:00:00Z'))

afterEach(async () => {
  await stopHabitDetailApi()
  expect(unexpectedRequests).toEqual([])
})

it.each([true, false])('sends no log for an unavailable monthly child with skipped=%s', async (skipped) => {
  const schedule = makeMonthlyChildDaySchedule('2026-08-28', '2026-09-28')
  schedule.children[0]!.isSkippedOnDate = skipped
  server.detail = { ...makeHabitDetail(), frequencyUnit: 'Month', days: [], children: schedule.children }
  server.dated = [schedule]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  expect(renderedText(childRow(tree))).toContain(skipped ? 'habits.statusDot.skip' : 'calendar.dayCell.notScheduled')
  const toggle = childCheck(tree)
  expect(toggle.props.accessibilityState).toMatchObject({ disabled: true })
  await press(toggle)
  await settle(client)
  expect(writeRequests()).toEqual([])
})

it('keeps one offline log across a remount and sends it once', async () => {
  const client = newHabitDetailClient()
  const { tree: first } = await renderHabitDetail({ date: '2026-08-28', client })
  setOnline(false)
  await press(controls(first.root, LOG)[0]!)
  await settle(client)
  expect(controls(first.root, UNLOG)).not.toHaveLength(0)
  await act(() => { first.unmount() })

  const { tree: second } = await renderHabitDetail({ date: '2026-08-28', client })
  await press(controls(second.root, UNLOG)[0]!)
  await settle(client)
  expect(controls(second.root, UNLOG)).not.toHaveLength(0)
  expect(getQueuedMutations()).toHaveLength(1)
  expect(writeRequests()).toEqual([])

  setOnline(true)
  await act(async () => { await flushQueuedMutations() })
  expect(writeRequests()).toEqual([logRequest('habit-1', '2026-08-28')])
  expect(getQueuedMutations()).toEqual([])
})

it.each([
  { kind: 'recurring', child: doneOn('2026-08-28'), date: '2026-08-28', asks: true },
  { kind: 'general', child: generalDone, date: '2026-08-29', asks: false },
  { kind: 'general', child: generalDone, date: '2026-08-28', asks: true },
])('unlogs a done $kind child on the selected date $date', async ({ child, date, asks }) => {
  server.dated = [scheduleWithChild(child)]
  const { tree, client } = await renderHabitDetail({ date })
  await press(childCheck(tree))
  if (asks) {
    expect(writeRequests()).toEqual([])
    const confirm = tree.root.findAllByType(PillButton).find((button) => button.props.children === 'habits.detail.logDateConfirmUnlog')!
    await act(() => { (confirm.props.onClick as () => void)() })
  }
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('child-1', date)])
})

it('takes the optimistic log back and shows the error after a failed log', async () => {
  server.logStatus = 500
  const { tree, client } = await renderHabitDetail({ date: '2026-08-28' })
  await press(controls(tree.root, LOG)[0]!)
  await settle(client)
  expect(writeRequests()).toEqual([logRequest('habit-1', '2026-08-28')])
  expect(controls(tree.root, LOG)).not.toHaveLength(0)
  expect(renderedText(tree.root)).toContain('toast.errors.server')
})

it.each(['2020-01-01', '2030-01-01'])('sends and queues nothing for the outside date %s', async (date) => {
  const { tree, client } = await renderHabitDetail({ date })
  await press(controls(tree.root, LOG)[0]!)
  await settle(client)
  expect(renderedText(tree.root)).toContain('habits.detail.logDateUnavailable')
  expect(writeRequests()).toEqual([])
  expect(getQueuedMutations()).toEqual([])
})

it.each(['log', 'unlog'] as const)('refuses a stale detail and child %s right after account midnight', async (intent) => {
  vi.setSystemTime(new Date('2026-08-30T09:59:59Z'))
  server.profile = { ...server.profile, timeZone: 'Pacific/Kiritimati' }
  if (intent === 'unlog') server.logs = [{ id: 'selected', date: '2026-08-23', value: 1, createdAtUtc: '2026-08-23T12:00:00Z' }]
  server.dated = [scheduleWithChild(intent === 'unlog' ? doneOn('2026-08-23') : { scheduledDates: ['2026-08-23'] })]
  const { tree, client } = await renderHabitDetail({ date: '2026-08-23' })
  const header = controls(tree.root, intent === 'log' ? LOG : UNLOG)[0]!
  const child = childCheck(tree)
  vi.setSystemTime(new Date('2026-08-30T10:00:01Z'))
  for (const stale of [header, child]) {
    await press(stale)
    await settle(client)
    expect(renderedText(tree.root)).toContain('habits.detail.logDateUnavailable')
  }
  expect(writeRequests()).toEqual([])
  expect(getQueuedMutations()).toEqual([])
})
