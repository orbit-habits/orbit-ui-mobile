import { describe, expect, it, vi } from 'vitest'
import type { HabitLog } from '../types/calendar'
import { habitDetailSchema, habitFullDetailSchema, normalizedHabitSchema, updateHabitRequestSchema, type HabitMetrics, type UpdateHabitRequest } from '../types/habit'
import { normalizeHabitDetailForDrill } from '../utils/drill-navigation'
import {
  appendHabitDetailChild, buildHabitDetailSchedulePatch, buildHabitDetailTimePatch, canInlineEditHabitSchedule, buildHabitDetailUpdateRequest, buildHabitDetailChildDateModel, buildHabitHistoryMonth, buildHabitStripModel, canNavigateHabitHistoryBack, canNavigateHabitHistoryForward, buildHabitDetailReminderRows, createHabitDetailWriteQueue, createAccountScopedHabitDetailWriteQueue, isHabitDetailCompletionDisabled, getHabitHistoryLog, getHabitStartDate, parseHabitHistoryDate, hasAuthoritativeHabitRelationshipState, isHabitCompletedOnDate, isHabitHistoryMonthLoaded, isHabitSlipping, countDoneInRecentDays, mergeHabitDetailWithScopedHabit, removeHabitDetailChild, shouldResetHabitChecklist, shouldShowHabitMetrics,
} from '../utils/habit-detail-flow'
import { createMockHabit } from './factories'
import {
  makeHabitDetail,
  makeEnrichedHabitDetail,
  makeHabitScheduleItem,
  makeMonthlyChildDaySchedule,
  makeTaggedNestedHabitScheduleItem,
  makeHabitDetailScopedParent,
  makeLoggedGeneralHabitDetailChild,
} from '../test-support/habit-detail-fixtures'
import { habitDetailToNormalized, normalizeHabitQueryData } from '../utils/habit-normalization'
import { formatAPIDate, parseAPIDate } from '../utils/dates'

const recurring = {
  createdAtUtc: '2026-01-01T12:00:00Z',
  days: ['Monday', 'Wednesday', 'Friday'],
  dueDate: '2026-08-28',
  endDate: null,
  frequencyQuantity: 1,
  frequencyUnit: 'Week',
  isBadHabit: false,
  isGeneral: false,
  isFlexible: false,
}
const today = new Date(2026, 7, 28)

describe('nullable detail temporal writes', () => {
  it.each([
    { title: 'Read daily' },
    { emoji: '📖' },
    { description: 'A short chapter' },
    { frequencyUnit: 'Week', frequencyQuantity: 2, days: [] },
    { reminderEnabled: true, scheduledReminders: [{ when: 'same_day', time: '07:00' }] },
    { isBadHabit: true, slipAlertEnabled: true },
    { goalIds: [] },
    { checklistItems: [{ text: 'Open book', isChecked: false }] },
  ] satisfies Parameters<typeof buildHabitDetailUpdateRequest>[1][])(
    'serializes unset times after authoritative normalization for %j',
    async (patch) => {
      for (const dueTime of [null, '08:00:00']) {
        const detail = { ...makeHabitDetail(), dueTime }
        const habit = mergeHabitDetailWithScopedHabit(detail, makeHabitDetailScopedParent(), detail.dueDate)
        expect(habit.dueEndTime).toBe('')
        const queue = createAccountScopedHabitDetailWriteQueue(1, () => 1)
        const write = vi.fn(async (request: UpdateHabitRequest) => {
          const outgoing = updateHabitRequestSchema.parse(request)
          expect(JSON.parse(JSON.stringify(outgoing))).toMatchObject({
            ...patch, dueTime, dueEndTime: null, endDate: null,
          })
          expect(outgoing).not.toHaveProperty('clearEndDate')
          return true
        })
        expect(await queue.save(habit, patch, write)).toBe(true)
        expect(write).toHaveBeenCalledOnce()
      }
    },
  )

  it('saves an untimed one-time child through normalization and the account queue', async () => {
    const detail = { ...makeHabitDetail(), id: 'child-1', frequencyUnit: null, frequencyQuantity: null, days: [], children: [] }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    const queue = createAccountScopedHabitDetailWriteQueue(1, () => 1)
    const write = vi.fn(async (request: UpdateHabitRequest) => {
      const outgoing = JSON.parse(JSON.stringify(updateHabitRequestSchema.parse(request)))
      expect(outgoing).toMatchObject({ title: 'Read daily', dueTime: null, dueEndTime: null, endDate: null, scheduledReminders: [], reminderTimes: [] })
      expect(outgoing).not.toHaveProperty('frequencyUnit')
      expect(outgoing).not.toHaveProperty('frequencyQuantity')
      return true
    })
    expect(await queue.save(habit, { title: 'Read daily' }, write)).toBe(true)
    expect(write).toHaveBeenCalledOnce()
  })

  it.each(['dueTime', 'dueEndTime'] as const)('resolves current and explicit %s values before serialization', (field) => {
    const detail = { ...makeHabitDetail(), dueTime: '08:00', dueEndTime: '09:00:00' }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    for (const value of [undefined, null, '', '00:00', '00:00:00', '12:34', '12:34:56', 'invalid']) {
      const request = buildHabitDetailUpdateRequest(habit, { [field]: value })
      expect(request[field]).toBe(value === undefined ? habit[field] : value === '' ? null : value)
      const other = field === 'dueTime' ? 'dueEndTime' : 'dueTime'
      expect(request[other]).toBe(habit[other])
    }
    expect(buildHabitDetailUpdateRequest(habit, {})[field]).toBe(habit[field])
    expect(buildHabitDetailUpdateRequest(habit, { [field]: habit[field] })[field]).toBe(habit[field])
  })

  it.each([null, '2026-12-31'])('preserves nullable end date %s and its explicit removal intent', (endDate) => {
    const detail = { ...makeHabitDetail(), endDate }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    const rename = buildHabitDetailUpdateRequest(habit, { title: 'Read daily' })
    expect(rename.endDate).toBe(endDate)
    expect(rename).not.toHaveProperty('clearEndDate')
    const clear = buildHabitDetailUpdateRequest(habit, { endDate: null })
    expect(clear.endDate).toBeNull()
    if (endDate) expect(clear.clearEndDate).toBe(true)
    else expect(clear).not.toHaveProperty('clearEndDate')
  })

  it('keeps an explicit time clear and its reminder intent across queued edits', async () => {
    const detail = { ...makeHabitDetail(), dueTime: '08:00', dueEndTime: '09:00', reminderEnabled: true, reminderTimes: [15] }
    const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
    const queue = createAccountScopedHabitDetailWriteQueue(1, () => 1)
    let finish!: (saved: boolean) => void
    const write = vi.fn().mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve })).mockResolvedValue(true)
    const clear = queue.save(habit, buildHabitDetailTimePatch('', habit)!, write)
    const rename = queue.save(habit, { title: 'Read daily' }, write)
    finish(true)
    expect(await clear).toBe(true)
    expect(await rename).toBe(true)
    expect(write.mock.lastCall![0]).toMatchObject({ title: 'Read daily', dueTime: null, dueEndTime: null, reminderEnabled: false, reminderTimes: [], scheduledReminders: [] })
  })
})

it('selects only active history logs and parses the saved dates', () => {
  const logs: HabitLog[] = [
    { id: 'removed', date: '2026-08-27', value: 0, createdAtUtc: '2026-08-27T12:00:00Z' },
    { id: 'active', date: '2026-08-27', value: 1, createdAtUtc: '2026-08-27T13:00:00Z' },
  ]
  expect(getHabitHistoryLog(logs, '2026-08-27')?.id).toBe('active')
  expect(getHabitHistoryLog(logs, '2026-08-28')).toBeNull()
  expect(getHabitStartDate('2026-08-01T12:00:00Z').toISOString()).toBe('2026-08-01T12:00:00.000Z')
  expect(parseHabitHistoryDate('2026-08-27').getFullYear()).toBe(2026)
  expect(makeLoggedGeneralHabitDetailChild()).toMatchObject({
    isGeneral: true, isCompleted: true, isLoggedInRange: false,
  })
})
const log = (date: string, createdAtUtc = `${date}T12:00:00Z`): HabitLog => ({
  id: date,
  date,
  value: 1,
  createdAtUtc,
})

describe('habit detail flow model', () => {
  it('accepts a one-time detail with nullable frequency and no weekdays', () => {
    const schedule = {
      frequencyUnit: null,
      frequencyQuantity: null,
      schedule: 'OneTime',
      dueDate: '2026-10-26',
      startDate: '2026-10-20',
      days: [],
    }
    const detail = habitDetailSchema.parse({ ...makeEnrichedHabitDetail(), ...schedule })

    expect(detail).toMatchObject(schedule)
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, schedule.startDate))
      .toMatchObject({ ...schedule, title: detail.title })
  })

  it('appends and removes children in a mounted detail tree', () => {
    const parent = { ...createMockHabit({ id: 'parent-1', isGeneral: true }), children: [] }
    const withChild = appendHabitDetailChild(parent, 'offline-child-1', {
      title: 'Warmup',
      dueDate: '',
      checklistItems: [{ text: 'Shoes', isChecked: false }],
    })

    expect(withChild.children[0]).toMatchObject({
      id: 'offline-child-1',
      title: 'Warmup',
      dueDate: parent.dueDate,
      isGeneral: true,
      position: 0,
    })
    expect(removeHabitDetailChild(withChild, 'offline-child-1').children).toEqual([])
  })

  it('removes a nested child without dropping its ancestors', () => {
    const nested = { ...createMockHabit({ id: 'nested-1' }), children: [] }
    const child = { ...createMockHabit({ id: 'child-1' }), children: [nested] }
    const parent = { ...createMockHabit({ id: 'parent-1' }), children: [child] }

    expect(removeHabitDetailChild(parent, 'nested-1').children[0]?.children).toEqual([])
  })

  it('omits unowned fields from inline updates and includes explicit values', () => {
    const habit = createMockHabit({
      slipAlertEnabled: true,
      linkedGoals: [{ id: 'goal-1', title: 'Read more' }],
    })

    const rename = buildHabitDetailUpdateRequest(habit, { title: 'Read daily' })
    expect(rename).not.toHaveProperty('slipAlertEnabled')
    expect(rename).not.toHaveProperty('goalIds')

    expect(buildHabitDetailUpdateRequest(habit, { slipAlertEnabled: false }))
      .toMatchObject({ slipAlertEnabled: false })
    expect(buildHabitDetailUpdateRequest(habit, { goalIds: [] }))
      .toMatchObject({ goalIds: [] })
  })

  it('builds schedule, reminder, and text field updates without dropping habit data', () => {
    const habit = createMockHabit({
      description: 'Old description',
      dueTime: '08:00',
      reminderEnabled: true,
      reminderTimes: [15],
    })
    const scheduledReminders = [{ time: '20:30', when: 'same_day' as const }]
    const request = buildHabitDetailUpdateRequest(habit, {
      description: 'New description',
      dueTime: '09:15',
      endDate: '2026-12-31',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      days: ['Tuesday', 'Thursday'],
      reminderEnabled: true,
      reminderTimes: [30],
      scheduledReminders,
    })

    expect(request).toMatchObject({
      title: habit.title,
      description: 'New description',
      dueTime: '09:15',
      endDate: '2026-12-31',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
      days: ['Tuesday', 'Thursday'],
      reminderEnabled: true,
      reminderTimes: [30],
      scheduledReminders,
    })
  })

  it('uses the explicit API signal when an inline edit clears the end date', () => {
    const habit = createMockHabit({ endDate: '2026-12-31' })

    expect(buildHabitDetailUpdateRequest(habit, { endDate: null })).toMatchObject({
      endDate: null,
      clearEndDate: true,
    })
  })

  it('builds valid inline schedule patches and clears non-daily weekdays', () => {
    expect(buildHabitDetailSchedulePatch('Day', 1, ['Monday'])).toEqual({
      frequencyUnit: 'Day',
      frequencyQuantity: 1,
      days: ['Monday'],
    })
    expect(buildHabitDetailSchedulePatch('Week', 3, ['Monday'])).toEqual({
      frequencyUnit: 'Week',
      frequencyQuantity: 3,
      days: [],
    })
    expect(buildHabitDetailSchedulePatch('Day', 2, ['Monday'])).toMatchObject({ days: [] })
    expect(buildHabitDetailSchedulePatch('Day', 0, [])).toBeNull()
    expect(buildHabitDetailSchedulePatch('Day', 1.5, [])).toBeNull()
    expect(canInlineEditHabitSchedule(makeHabitDetailScopedParent())).toBe(true)
    expect(canInlineEditHabitSchedule({ ...makeHabitDetailScopedParent(), frequencyUnit: null })).toBe(false)
    expect(canInlineEditHabitSchedule({ ...makeHabitDetailScopedParent(), isGeneral: true })).toBe(false)
    expect(canInlineEditHabitSchedule({ ...makeHabitDetailScopedParent(), isFlexible: true })).toBe(false)
  })


  it('lists reminder clocks with their offsets and calendar days', () => {
    const habit = createMockHabit({ dueTime: '09:00', reminderEnabled: true, reminderTimes: [0, 30], scheduledReminders: [{ when: 'same_day', time: '08:00' }, { when: 'day_before', time: '20:00' }] })
    const translate = (key: string) => key
    expect(buildHabitDetailReminderRows(habit, translate)).toEqual([
      { key: 'offset:0', time: '09:00', label: 'habits.detail.reminderHabitTime' },
      { key: 'offset:30', time: '08:30', label: 'habits.form.reminder30min' },
      { key: 'same_day:08:00', time: '08:00', label: 'habits.detail.reminderSameDay' },
      { key: 'day_before:20:00', time: '20:00', label: 'habits.detail.reminderDayBefore' },
    ])
    expect(buildHabitDetailReminderRows({ ...habit, reminderEnabled: false }, translate)).toEqual([])
    expect(buildHabitDetailReminderRows({ ...habit, dueTime: null }, translate)).toHaveLength(2)
    expect(buildHabitDetailReminderRows({ ...habit, dueTime: '00:10', reminderTimes: [30], scheduledReminders: [] }, translate)[0]?.time).toBe('23:40')
  })

  it('serializes pending edits and omits a rejected edit from subsequent updates', async () => {
    const queue = createHabitDetailWriteQueue()
    const habit = createMockHabit({ dueTime: '09:00' })
    let finish!: (saved: boolean) => void
    const write = vi.fn().mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve })).mockResolvedValue(true)
    const first = queue.save(habit, { dueTime: '10:15' }, write)
    const second = queue.save(habit, { isBadHabit: true }, write)
    expect(write).toHaveBeenCalledOnce()
    finish(false)
    expect(await first).toBe(false)
    expect(await second).toBe(true)
    expect(write.mock.calls.at(-1)![0]).toMatchObject({ dueTime: '09:00', isBadHabit: true })
    await queue.save(habit, { description: 'A note' }, write)
    expect(write.mock.calls.at(-1)![0]).toMatchObject({ isBadHabit: true, description: 'A note' })
    await queue.save({ ...habit, isBadHabit: true }, { description: 'Another note' }, write)
    await queue.save(habit, { endDate: '2026-12-31' }, write)
    expect(write.mock.calls.at(-1)![0]).toMatchObject({ isBadHabit: false, description: 'Another note' })
  })

  it('preserves a delayed successful edit across optimistic and reverted queued snapshots', async () => {
    const queue = createHabitDetailWriteQueue()
    const habit = createMockHabit({ dueTime: '09:00' })
    let finish!: (saved: boolean) => void
    const write = vi.fn().mockImplementationOnce(() => new Promise<boolean>((resolve) => { finish = resolve })).mockResolvedValue(true)
    const time = queue.save(habit, { dueTime: '10:15' }, write)
    const emoji = queue.save({ ...habit, dueTime: '10:15' }, { emoji: '💧' }, write)
    const description = queue.save(habit, { description: 'Drink water' }, write)
    expect(write).toHaveBeenCalledOnce()
    finish(true)
    expect(await time).toBe(true)
    expect(await emoji).toBe(true)
    expect(await description).toBe(true)
    expect(write.mock.calls.map(([request]) => request.dueTime)).toEqual(['10:15', '10:15', '10:15'])
    expect(write.mock.calls[2]![0]).toMatchObject({ emoji: '💧', description: 'Drink water' })
  })

  it('drops acknowledged slip-alert edits before later updates', async () => {
    const queue = createHabitDetailWriteQueue()
    const habit = createMockHabit({ isBadHabit: true, slipAlertEnabled: true })
    const write = vi.fn().mockResolvedValue(true)
    await queue.save(habit, { slipAlertEnabled: false }, write)
    await queue.save({ ...habit, slipAlertEnabled: false }, { description: 'A note' }, write)
    await queue.save(habit, { title: 'Updated title' }, write)
    expect(write.mock.calls.at(-1)![0]).not.toHaveProperty('slipAlertEnabled')
  })

  it('stops queued writes when the account changes during a delayed write', async () => {
    let generation = 1
    const queue = createAccountScopedHabitDetailWriteQueue(1, () => generation)
    const habit = createMockHabit()
    let finish!: (saved: boolean) => void
    const write = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    const first = queue.save(habit, { title: 'Edited' }, write)
    const second = queue.save(habit, { description: 'Queued' }, write)
    generation = 2
    finish(true)
    expect(await first).toBe(false)
    expect(await second).toBe(false)
    expect(write).toHaveBeenCalledOnce()
  })

  it('allows successful and rejected writes in the current account scope', async () => {
    const queue = createAccountScopedHabitDetailWriteQueue(1, () => 1)
    const write = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
    expect(await queue.save(createMockHabit(), { title: 'Rejected' }, write)).toBe(false)
    expect(await queue.save(createMockHabit(), { description: 'Saved' }, write)).toBe(true)
    expect(write.mock.calls[1]![0].title).not.toBe('Rejected')
  })

  it('keeps detail completion inside the selected date boundary', () => {
    const habit = createMockHabit()
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-28', '2026-08-28')).toBe(false)
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-20', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled(habit, '2026-08-29', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled(null, '2026-08-29', '2026-08-28')).toBe(true)
    expect(isHabitDetailCompletionDisabled({ ...habit, frequencyUnit: null, isGeneral: false }, '2026-08-29', '2026-08-28')).toBe(false)
  })

  it('validates inline times and clears a stale end when the start changes', () => {
    const habit = { dueTime: '08:00', dueEndTime: '09:00' }
    expect(buildHabitDetailTimePatch('later', habit)).toBeNull()
    expect(buildHabitDetailTimePatch('', habit)).toEqual({
      dueTime: null,
      dueEndTime: null,
      reminderEnabled: false,
      reminderTimes: [],
      scheduledReminders: [],
    })
    expect(buildHabitDetailTimePatch('10:00', habit)).toEqual({ dueTime: '10:00', dueEndTime: null })
    expect(buildHabitDetailTimePatch('08:00', habit)).toEqual({ dueTime: '08:00', dueEndTime: '09:00' })

    const source = createMockHabit(habit)
    expect(buildHabitDetailUpdateRequest(source, buildHabitDetailTimePatch('', habit)!)).toMatchObject({
      dueTime: null,
      dueEndTime: null,
    })
    expect(buildHabitDetailUpdateRequest(source, buildHabitDetailTimePatch('10:00', habit)!)).toMatchObject({
      dueTime: '10:00',
      dueEndTime: null,
    })
  })

  it('disables and clears reminders when due time is cleared', () => {
    const habit = createMockHabit({
      dueTime: '09:00',
      dueEndTime: '10:00',
      reminderEnabled: true,
      reminderTimes: [15, 30],
      scheduledReminders: [{ when: 'same_day', time: '08:00' }],
    })
    const patch = buildHabitDetailTimePatch('', habit)

    expect(patch).toEqual({
      dueTime: null,
      dueEndTime: null,
      reminderEnabled: false,
      reminderTimes: [],
      scheduledReminders: [],
    })
    expect(buildHabitDetailUpdateRequest(habit, patch!)).toMatchObject(patch!)
  })

  it('merges scoped relationship and selected-date state into detail data', () => {
    const detail = makeHabitDetail()
    const scoped = makeHabitDetailScopedParent()
    const merged = mergeHabitDetailWithScopedHabit(detail, scoped, '2026-08-28')

    expect(merged).toMatchObject({
      title: detail.title,
      tags: scoped.tags,
      linkedGoals: scoped.linkedGoals,
      instances: scoped.instances,
    })
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28').title)
      .toBe(detail.title)
  })

  it('keeps authoritative relationships when the selected date has no schedule item', () => {
    const detail = { ...makeHabitDetail(), isBadHabit: true }
    const authoritative = {
      ...makeHabitDetailScopedParent(),
      isBadHabit: true,
      linkedGoals: [{ id: 'goal-1', title: 'Read more' }],
      slipAlertEnabled: true,
      instances: [],
    }

    expect(mergeHabitDetailWithScopedHabit(detail, authoritative, '2026-08-29', undefined)).toMatchObject({
      linkedGoals: authoritative.linkedGoals,
      slipAlertEnabled: true,
      instances: [],
    })
  })

  it('uses the selected-date relationship state for a general habit', () => {
    const detail = { ...makeHabitDetail(), isGeneral: true }
    const scoped = {
      ...makeHabitDetailScopedParent(),
      isGeneral: true,
      linkedGoals: [{ id: 'goal-general', title: 'Stay balanced' }],
      slipAlertEnabled: true,
    }

    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28', scoped)).toMatchObject({
      linkedGoals: scoped.linkedGoals,
      slipAlertEnabled: true,
    })
  })

  it('gates relationship controls by authority in real normalized schedule rows', () => {
    const detail = makeHabitDetail()
    const normalized = normalizeHabitQueryData([makeHabitScheduleItem()])
    const authoritative = normalized.habitsById.get('habit-1')
    const nestedChild = normalized.habitsById.get('child-1')
    const general = normalizeHabitQueryData([makeHabitScheduleItem({ isGeneral: true })])
      .habitsById.get('habit-1')

    expect(hasAuthoritativeHabitRelationshipState(detail, authoritative, undefined)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState({ ...detail, isGeneral: true }, undefined, general)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState(detail, nestedChild, nestedChild)).toBe(false)
  })

  it('merges nested list enrichment without granting relationship authority', () => {
    const detail = { ...makeHabitDetail(), id: 'child-1', isBadHabit: true, children: [] }
    const nestedChild = normalizeHabitQueryData([makeTaggedNestedHabitScheduleItem()])
      .habitsById.get('child-1')
    const merged = mergeHabitDetailWithScopedHabit(detail, nestedChild, '2026-08-28', nestedChild)

    expect(merged.tags).toEqual([{ id: 'tag-child', name: 'Nested focus', color: '#123456' }])
    expect(merged.linkedGoals).toEqual([])
    expect(merged.slipAlertEnabled).toBe(false)
    expect(hasAuthoritativeHabitRelationshipState(detail, nestedChild, nestedChild)).toBe(false)
  })

  it('builds a 30 day habit strip without a frozen state', () => {
    const model = buildHabitStripModel(recurring, [log('2026-08-28')], today, 'en')
    expect(model.days).toHaveLength(30)
    expect(model.days.at(-1)).toBe('done')
    expect(model.days).not.toContain('frozen')
  })

  it('derives slipping from zero streak, a fallen rate, and three days without logs', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 12,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 41,
      totalCompletions: 12,
      lastCompletedDate: '2026-08-20',
    }
    expect(isHabitSlipping(recurring, metrics, [log('2026-08-20')], today, 'UTC')).toBe(true)
    expect(isHabitSlipping(recurring, metrics, [log('2026-08-27')], today, 'UTC')).toBe(false)
  })

  it('counts only the done days inside the recent window', () => {
    const days = ['done', 'done', 'missed', 'not-scheduled', 'done', 'missed', 'done', 'done'] as const
    expect(countDoneInRecentDays(days, 7)).toBe(4)
    expect(countDoneInRecentDays(days, 2)).toBe(2)
    expect(countDoneInRecentDays([], 7)).toBe(0)
  })

  it('does not call a newly created habit slipping', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 0,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 0,
      totalCompletions: 0,
      lastCompletedDate: null,
    }
    expect(isHabitSlipping({ ...recurring, createdAtUtc: '2026-08-28T12:00:00Z' }, metrics, [], today, 'UTC')).toBe(false)
  })

  it('checks the three day window in the account timezone', () => {
    const accountToday = parseAPIDate('2026-08-31')
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 0,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 0,
      totalCompletions: 0,
      lastCompletedDate: null,
    }
    const accountYesterday = { ...recurring, createdAtUtc: '2026-08-29T12:00:00Z' }
    const accountWindowStart = { ...recurring, createdAtUtc: '2026-08-28T12:00:00Z' }
    expect(formatAPIDate(new Date(accountYesterday.createdAtUtc))).toBe('2026-08-29')
    expect(isHabitSlipping(accountYesterday, metrics, [], accountToday, 'Pacific/Kiritimati')).toBe(false)
    expect(isHabitSlipping(accountWindowStart, metrics, [], accountToday, 'Pacific/Kiritimati')).toBe(true)
  })

  it('treats clean bad-habit dates as resistance and positive logs as slips', () => {
    const badHabit = {
      ...recurring,
      createdAtUtc: '2026-07-30T12:00:00Z',
      days: [],
      frequencyUnit: 'Day',
      isBadHabit: true,
    }
    const slip = log('2026-08-28')
    const withSlip = buildHabitStripModel(badHabit, [slip], today, 'en')
    const slipHistory = buildHabitHistoryMonth(badHabit, [slip], today, today, 1)
    const withSlipCompletionRate =
      (withSlip.days.filter((outcome) => outcome === 'done').length / withSlip.days.length) * 100

    expect(withSlip.days.at(-1)).toBe('missed')
    expect(withSlip.days.filter((outcome) => outcome === 'done')).toHaveLength(29)
    expect(withSlipCompletionRate).toBeCloseTo(96.67, 2)
    expect(slipHistory.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('none')
    expect(isHabitCompletedOnDate(badHabit, [slip], '2026-08-28', 1)).toBe(false)

    const clean = buildHabitStripModel(badHabit, [], today, 'en')
    const cleanHistory = buildHabitHistoryMonth(badHabit, [], today, today, 1)
    const cleanCompletionRate =
      (clean.days.filter((outcome) => outcome === 'done').length / clean.days.length) * 100
    expect(clean.days.at(-1)).toBe('done')
    expect(clean.days.filter((outcome) => outcome === 'done')).toHaveLength(30)
    expect(cleanCompletionRate).toBeCloseTo(100)
    expect(cleanHistory.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('full')
    expect(isHabitCompletedOnDate(badHabit, [], '2026-08-28', 1)).toBe(true)
  })

  it.each([0, 1] as const)('uses week start %i for Sunday bad-habit completion', (weekStartsOn) => {
    const habit = { ...makeHabitDetail(), children: [], days: [],
      createdAtUtc: '2026-01-01T12:00:00Z', isBadHabit: true,
      frequencyUnit: 'Day', frequencyQuantity: 1, intervalWeeks: 2,
      scheduledStartDate: '2026-01-31', dueDate: '2026-03-09' }
    const dateStr = '2026-03-01'
    const date = parseAPIDate(dateStr)
    const scheduled = weekStartsOn === 1

    expect(buildHabitHistoryMonth(habit, [], date, date, weekStartsOn)
      .find((day) => day.dateStr === dateStr)?.outcome).toBe(scheduled ? 'full' : 'not-scheduled')
    expect(buildHabitStripModel(habit, [], date, 'en', weekStartsOn).days.at(-1))
      .toBe(scheduled ? 'done' : 'not-scheduled')
    expect(isHabitCompletedOnDate(habit, [], dateStr, weekStartsOn)).toBe(scheduled)
    expect(isHabitCompletedOnDate(habit, [log(dateStr)], dateStr, weekStartsOn)).toBe(false)
  })

  it('uses recent bad-habit logs as the slipping signal', () => {
    const metrics: HabitMetrics = {
      currentStreak: 0,
      longestStreak: 12,
      weeklyCompletionRate: 0,
      monthlyCompletionRate: 41,
      totalCompletions: 12,
      lastCompletedDate: '2026-08-20',
    }
    const badHabit = { ...recurring, isBadHabit: true }

    expect(isHabitSlipping(badHabit, metrics, [log('2026-08-27')], today, 'UTC')).toBe(true)
    expect(isHabitSlipping(badHabit, metrics, [log('2026-08-20')], today, 'UTC')).toBe(false)
  })

  it('draws month outcomes from real logs and marks future and outside days', () => {
    const days = buildHabitHistoryMonth(recurring, [log('2026-08-28')], today, today, 1)
    expect(days).toHaveLength(42)
    expect(days.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('full')
    expect(days.some((day) => day.outsideMonth)).toBe(true)
    expect(days.some((day) => day.outcome === 'future')).toBe(true)
  })

  it('shows real logs for unscheduled and general history without inventing misses', () => {
    const general = {
      ...recurring,
      days: [],
      frequencyUnit: null,
      frequencyQuantity: null,
      isGeneral: true,
    }
    const model = buildHabitStripModel(general, [log('2026-08-28')], today, 'en')
    expect(model.days.at(-1)).toBe('done')
    expect(model.days.at(-2)).toBe('not-scheduled')
  })

  it('preserves non-unit daily and weekly cadence around the due-date anchor', () => {
    const everyOtherDay = {
      ...recurring,
      days: [],
      dueDate: '2026-08-28',
      frequencyUnit: 'Day',
      frequencyQuantity: 2,
    }
    const daily = buildHabitHistoryMonth(everyOtherDay, [], today, today, 1)
    expect(daily.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('none')
    expect(daily.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')

    const everyOtherWeek = {
      ...recurring,
      days: ['Monday'],
      dueDate: '2026-08-24',
      frequencyQuantity: 2,
    }
    const weekly = buildHabitHistoryMonth(everyOtherWeek, [], today, today, 1)
    expect(weekly.find((day) => day.dateStr === '2026-08-24')?.outcome).toBe('none')
    expect(weekly.find((day) => day.dateStr === '2026-08-17')?.outcome).toBe('not-scheduled')
    expect(weekly.find((day) => day.dateStr === '2026-08-10')?.outcome).toBe('none')
  })

  it('preserves non-unit monthly cadence while clamping short months', () => {
    const everyOtherMonth = {
      ...recurring,
      createdAtUtc: '2026-01-31T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      frequencyUnit: 'Month',
      frequencyQuantity: 2,
    }
    const february = buildHabitHistoryMonth(
      everyOtherMonth,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 3, 1),
      1,
    )
    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('not-scheduled')

    const march = buildHabitHistoryMonth(
      everyOtherMonth,
      [],
      new Date(2026, 2, 1),
      new Date(2026, 3, 1),
      1,
    )
    expect(march.find((day) => day.dateStr === '2026-03-31')?.outcome).toBe('none')
    expect(march.find((day) => day.dateStr === '2026-03-30')?.outcome).toBe('not-scheduled')
  })

  it('preserves non-unit yearly cadence and maps leap-day anchors in common years', () => {
    const everyOtherYear = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2024-02-29',
      frequencyUnit: 'Year',
      frequencyQuantity: 2,
    }
    const leapYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2024, 1, 1),
      new Date(2024, 2, 1),
      1,
    )
    expect(leapYear.find((day) => day.dateStr === '2024-02-29')?.outcome).toBe('none')

    const skippedYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2025, 1, 1),
      new Date(2025, 2, 1),
      1,
    )
    expect(skippedYear.find((day) => day.dateStr === '2025-02-28')?.outcome).toBe('not-scheduled')

    const commonYear = buildHabitHistoryMonth(
      everyOtherYear,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 2, 1),
      1,
    )
    expect(commonYear.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('none')
    expect(commonYear.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')
  })

  it('keeps one-time, flexible, creation, and end schedule bounds distinct', () => {
    const oneTime = buildHabitHistoryMonth(
      {
        ...recurring,
        days: [],
        dueDate: '2026-08-28',
        frequencyUnit: null,
        frequencyQuantity: null,
      },
      [],
      today,
      today,
      1,
    )
    expect(oneTime.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('none')
    expect(oneTime.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')

    const flexibleHabit = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      frequencyQuantity: 3,
      flexibleTarget: 3,
      isFlexible: true,
    }
    const satisfiedLogs = [log('2026-08-24'), log('2026-08-25'), log('2026-08-26')]
    const flexible = buildHabitHistoryMonth(flexibleHabit, satisfiedLogs, today, today, 1)
    const flexibleStrip = buildHabitStripModel(flexibleHabit, satisfiedLogs, today, 'en', 1)
    expect(flexible.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')
    expect(flexibleStrip.days.at(-2)).toBe('not-scheduled')

    const unmetLogs = satisfiedLogs.slice(0, 2)
    const unmet = buildHabitHistoryMonth(flexibleHabit, unmetLogs, today, today, 1)
    expect(unmet.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('none')

    const bounded = buildHabitHistoryMonth(
      {
        ...recurring,
        createdAtUtc: '2026-08-27T12:00:00Z',
        days: [],
        endDate: '2026-08-27',
        frequencyUnit: 'Day',
      },
      [],
      today,
      today,
      1,
    )
    expect(bounded.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('not-scheduled')
    expect(bounded.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('none')
    expect(bounded.find((day) => day.dateStr === '2026-08-28')?.outcome).toBe('not-scheduled')
  })

  it.each([
    {
      frequencyUnit: 'Month',
      logs: [log('2026-08-01'), log('2026-08-15')],
    },
    {
      frequencyUnit: 'Year',
      logs: [log('2026-01-15'), log('2026-07-15')],
    },
  ])('keeps unlogged dates neutral in a satisfied flexible $frequencyUnit window', ({ frequencyUnit, logs }) => {
    const flexible = {
      ...recurring,
      days: [],
      dueDate: '2026-01-01',
      flexibleTarget: null,
      frequencyQuantity: 2,
      frequencyUnit,
      isFlexible: true,
    }
    const history = buildHabitHistoryMonth(flexible, logs, today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')
  })

  it('keeps flexible day targets isolated to their own date', () => {
    const flexibleDaily = {
      ...recurring,
      days: [],
      dueDate: '2026-08-01',
      flexibleTarget: 2,
      frequencyQuantity: 2,
      frequencyUnit: 'Day',
      isFlexible: true,
    }
    const sameDayLogs = [log('2026-08-27', '2026-08-27T08:00:00Z'), {
      ...log('2026-08-27', '2026-08-27T18:00:00Z'),
      id: '2026-08-27-evening',
    }]
    const history = buildHabitHistoryMonth(flexibleDaily, sameDayLogs, today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('full')
    expect(history.find((day) => day.dateStr === '2026-08-26')?.outcome).toBe('none')
  })

  it('reduces a flexible period target for skip logs', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      flexibleTarget: 2,
      frequencyQuantity: 2,
      isFlexible: true,
    }
    const skipped = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(
      flexibleWeekly,
      [log('2026-08-24'), skipped],
      today,
      today,
      1,
    )

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('not-scheduled')
  })

  it('subtracts a flexible window skip once from the invariant target', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-24',
      flexibleTarget: 1,
      frequencyQuantity: 2,
      isFlexible: true,
    }
    const skipped = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(flexibleWeekly, [skipped], today, today, 1)

    expect(history.find((day) => day.dateStr === '2026-08-27')?.outcome).toBe('none')
  })

  it('does not reuse a selected window target in an unrelated flexible window', () => {
    const flexibleWeekly = {
      ...recurring,
      days: [],
      dueDate: '2026-08-17',
      flexibleTarget: 1,
      frequencyQuantity: 2,
      isFlexible: true,
    }
    const selectedWindowSkip = { ...log('2026-08-25'), value: 0 }
    const history = buildHabitHistoryMonth(
      flexibleWeekly,
      [log('2026-08-17'), selectedWindowSkip],
      today,
      today,
      1,
    )

    expect(history.find((day) => day.dateStr === '2026-08-20')?.outcome).toBe('none')
  })

  it.each([
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-02-28', month: '2026-01-01', scheduled: '2026-01-31', rejected: '2026-01-28', today: '2026-02-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2025-02-28', month: '2024-02-01', scheduled: '2024-02-29', rejected: '2024-02-28', today: '2024-03-01' },
  ])('preserves $unit history and strip after the due date advances', (example) => {
    const detail = habitDetailSchema.parse({
      ...makeHabitDetail(),
      createdAtUtc: `${example.month}T12:00:00Z`,
      days: [],
      frequencyUnit: example.unit,
      frequencyQuantity: 1,
      dueDate: example.dueDate,
      scheduledStartDate: example.origin,
    })
    const habit = mergeHabitDetailWithScopedHabit(detail, makeHabitDetailScopedParent(), example.today)
    expect(normalizedHabitSchema.parse(habit)).toMatchObject({
      scheduledStartDate: example.origin,
    })
    const before = { ...habit, dueDate: example.origin }
    const history = (source: typeof habit, logs: HabitLog[] = []) => buildHabitHistoryMonth(
      source, logs, parseAPIDate(example.month), parseAPIDate(example.today), 1,
    )
    expect(history(habit)).toEqual(history(before))
    expect(history(habit).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('none')
    expect(history(habit).find((day) => day.dateStr === example.rejected)?.outcome).toBe('not-scheduled')
    expect(history(habit, [log(example.scheduled)]).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('full')
    const strip = buildHabitStripModel(habit, [], parseAPIDate(example.today), 'en')
    expect(strip).toEqual(buildHabitStripModel(before, [], parseAPIDate(example.today), 'en'))
    expect(strip.days[28]).toBe('missed')
    const badHabit = { ...habit, isBadHabit: true }
    expect(history(badHabit).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('full')
    expect(history(badHabit, [log(example.scheduled)]).find((day) => day.dateStr === example.scheduled)?.outcome).toBe('none')
  })

  it.each([
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-05-31', quantity: 2, month: '2026-03-01', scheduled: '2026-03-31', rejected: '2026-03-28', today: '2026-04-01' },
    { unit: 'Month', origin: '2026-01-31', dueDate: '2026-03-31', quantity: 1, month: '2026-02-01', scheduled: '2026-02-28', rejected: '2026-02-27', today: '2026-03-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2026-02-28', quantity: 1, month: '2025-02-01', scheduled: '2025-02-28', rejected: '2025-02-27', today: '2025-03-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2027-02-28', quantity: 3, month: '2027-02-01', scheduled: '2027-02-28', rejected: '2027-02-27', today: '2027-03-01' },
    { unit: 'Year', origin: '2024-02-29', dueDate: '2029-02-28', quantity: 1, month: '2028-02-01', scheduled: '2028-02-29', rejected: '2028-02-28', today: '2028-03-01' },
  ])('uses the $unit origin phase and calendar clamp', (example) => {
    const habit = { ...recurring, days: [], createdAtUtc: '2024-01-01T12:00:00Z', frequencyUnit: example.unit,
      frequencyQuantity: example.quantity, dueDate: example.dueDate, scheduledStartDate: example.origin }
    const history = buildHabitHistoryMonth(habit, [], parseAPIDate(example.month), parseAPIDate(example.today), 1)
    expect(history.find((day) => day.dateStr === example.scheduled)?.outcome).toBe('none')
    expect(history.find((day) => day.dateStr === example.rejected)?.outcome).toBe('not-scheduled')
  })

  it('bounds stable monthly history to its start, cadence and end', () => {
    const habit = { ...recurring, days: [], createdAtUtc: '2026-01-01T12:00:00Z', frequencyUnit: 'Month',
      frequencyQuantity: 2, dueDate: '2026-07-31', scheduledStartDate: '2026-03-31', endDate: '2026-05-31' }
    for (const [month, scheduled] of [['2026-01-01', false], ['2026-03-01', true], ['2026-04-01', false], ['2026-05-01', true], ['2026-07-01', false]] as const) {
      const history = buildHabitHistoryMonth(habit, [], parseAPIDate(month), parseAPIDate('2026-08-01'), 1)
      expect(history.some((day) => !day.outsideMonth && day.outcome === 'none')).toBe(scheduled)
    }
  })

  describe.each([0, 1] as const)('interval weeks with week start %i', (weekStartsOn) => {
    it.each([
      { unit: 'Month', origin: '2026-01-31', dueDate: '2026-06-30', active: '2026-02-28', inactive: '2026-03-31' },
      { unit: 'Week', origin: '2026-01-31', dueDate: '2026-03-14', active: '2026-02-14', inactive: '2026-02-21' },
    ])('filters inactive $unit weeks in history and strip for good and bad habits', (example) => {
      const detail = habitDetailSchema.parse({ ...makeHabitDetail(), days: [],
        createdAtUtc: '2026-01-01T12:00:00Z', frequencyUnit: example.unit,
        frequencyQuantity: 1, intervalWeeks: 2, scheduledStartDate: example.origin,
        dueDate: example.dueDate })
      const habit = mergeHabitDetailWithScopedHabit(detail, makeHabitDetailScopedParent(), example.inactive)
      for (const isBadHabit of [false, true]) {
        const source = { ...habit, isBadHabit }
        const scheduledHistory = isBadHabit ? 'full' : 'none'
        const scheduledStrip = isBadHabit ? 'done' : 'missed'
        for (const [dateStr, scheduled] of [[example.active, true], [example.inactive, false]] as const) {
          const date = parseAPIDate(dateStr)
          const history = buildHabitHistoryMonth(source, [], date, date, weekStartsOn)
          const strip = buildHabitStripModel(source, [], date, 'en', weekStartsOn)
          expect(history.find((day) => day.dateStr === dateStr)?.outcome)
            .toBe(scheduled ? scheduledHistory : 'not-scheduled')
          expect(strip.days.at(-1)).toBe(scheduled ? scheduledStrip : 'not-scheduled')
        }
      }
    })

    it('uses calendar week boundaries for a Sunday month-end', () => {
      const habit = { ...makeHabitDetail(), days: [], createdAtUtc: '2026-01-01T12:00:00Z',
        frequencyUnit: 'Month', frequencyQuantity: 1, intervalWeeks: 2,
        scheduledStartDate: '2026-01-31', dueDate: '2026-06-30' }
      const date = parseAPIDate('2026-05-31')
      const history = buildHabitHistoryMonth(habit, [], date, date, weekStartsOn)
      expect(history.find((day) => day.dateStr === '2026-05-31')?.outcome)
        .toBe(weekStartsOn === 0 ? 'none' : 'not-scheduled')
      expect(buildHabitStripModel(habit, [], date, 'en', weekStartsOn).days.at(-1))
        .toBe(weekStartsOn === 0 ? 'missed' : 'not-scheduled')
    })
  })

  it('does not count an inactive interval week as bad-habit completion', () => {
    const habit = { ...makeHabitDetail(), days: [], createdAtUtc: '2026-01-01T12:00:00Z',
      isBadHabit: true, frequencyUnit: 'Month', frequencyQuantity: 1, intervalWeeks: 2,
      scheduledStartDate: '2026-01-31', dueDate: '2026-06-30' }
    expect(isHabitCompletedOnDate(habit, [], '2026-02-28', 1)).toBe(true)
    expect(isHabitCompletedOnDate(habit, [], '2026-03-31', 1)).toBe(false)
  })

  it.each([{}, { scheduledStartDate: null }])('keeps the legacy fallback without a stable date: %j', (origin) => {
    const habit = habitDetailSchema.parse({ ...makeHabitDetail(), ...origin, createdAtUtc: '2026-01-01T12:00:00Z', days: [], frequencyUnit: 'Month', dueDate: '2026-02-28' })
    const history = buildHabitHistoryMonth(habit, [], parseAPIDate('2026-01-01'), parseAPIDate('2026-02-01'), 1)
    expect(history.filter((day) => day.outcome === 'none')).toHaveLength(0)
    expect(buildHabitStripModel(habit, [], parseAPIDate('2026-02-01'), 'en').days).not.toContain('missed')
  })

  it('accepts nullable origins in both detail contracts and rejects malformed origins', () => {
    const detail = { ...makeHabitDetail(), scheduledStartDate: '2026-01-31' }
    expect(habitDetailSchema.parse(detail)).toMatchObject(detail)
    expect(habitFullDetailSchema.parse({ habit: detail, metrics: { currentStreak: 0, longestStreak: 0, weeklyCompletionRate: 0, monthlyCompletionRate: 0, totalCompletions: 0, lastCompletedDate: null }, logs: [] }).habit).toMatchObject(detail)
    expect(habitDetailSchema.parse({ ...detail, scheduledStartDate: null })).toMatchObject({ scheduledStartDate: null })
    for (const origin of [{ scheduledStartDate: '2026-02-30' }, { scheduledStartDate: '2026-01-31T00:00:00Z' }]) {
      expect(habitDetailSchema.safeParse({ ...detail, ...origin }).success).toBe(false)
    }
  })

  it('clamps monthly anchors and respects creation and end boundaries', () => {
    const monthly = {
      ...recurring,
      createdAtUtc: '2026-01-31T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      endDate: '2026-03-31',
      frequencyUnit: 'Month',
      frequencyQuantity: 1,
    }
    const february = buildHabitHistoryMonth(
      monthly,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 1, 28),
      1,
    )
    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('none')
    expect(february.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')

    const april = buildHabitHistoryMonth(monthly, [], new Date(2026, 3, 1), new Date(2026, 3, 30), 1)
    expect(april.find((day) => day.dateStr === '2026-04-30')?.outcome).toBe('not-scheduled')
  })

  it('does not infer monthly history from a due date that has advanced', () => {
    const movedMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-02-28',
      frequencyUnit: 'Month',
    }
    const january = buildHabitHistoryMonth(
      movedMonthly,
      [log('2026-01-31')],
      new Date(2026, 0, 1),
      new Date(2026, 2, 1),
      1,
    )

    expect(january.find((day) => day.dateStr === '2026-01-31')?.outcome).toBe('full')
    expect(january.find((day) => day.dateStr === '2026-01-28')?.outcome).toBe('not-scheduled')
    expect(january.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not infer monthly history from an advanced due date without logs', () => {
    const movedMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-02-28',
      frequencyUnit: 'Month',
    }
    const january = buildHabitHistoryMonth(
      movedMonthly,
      [],
      new Date(2026, 0, 1),
      new Date(2026, 2, 1),
      1,
    )

    expect(january.find((day) => day.dateStr === '2026-01-28')?.outcome).toBe('not-scheduled')
    expect(january.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not invent a common-year occurrence from an advanced leap-day due date', () => {
    const movedYearly = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2025-02-28',
      frequencyUnit: 'Year',
    }
    const february = buildHabitHistoryMonth(
      movedYearly,
      [log('2024-02-29')],
      new Date(2024, 1, 1),
      new Date(2024, 11, 31),
      1,
    )

    expect(february.find((day) => day.dateStr === '2024-02-29')?.outcome).toBe('full')
    expect(february.find((day) => day.dateStr === '2024-02-28')?.outcome).toBe('not-scheduled')
    expect(february.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('does not infer yearly history from an advanced due date without logs', () => {
    const movedYearly = {
      ...recurring,
      createdAtUtc: '2024-01-01T12:00:00Z',
      days: [],
      dueDate: '2025-02-28',
      frequencyUnit: 'Year',
    }
    const february = buildHabitHistoryMonth(
      movedYearly,
      [],
      new Date(2024, 1, 1),
      new Date(2024, 11, 31),
      1,
    )

    expect(february.find((day) => day.dateStr === '2024-02-28')?.outcome).toBe('not-scheduled')
    expect(february.filter((day) => day.outcome === 'none')).toHaveLength(0)
  })

  it('keeps reconstructing a monthly habit whose due date has not advanced', () => {
    const pendingMonthly = {
      ...recurring,
      createdAtUtc: '2026-01-01T12:00:00Z',
      days: [],
      dueDate: '2026-01-31',
      frequencyUnit: 'Month',
    }
    const february = buildHabitHistoryMonth(
      pendingMonthly,
      [],
      new Date(2026, 1, 1),
      new Date(2026, 1, 28),
      1,
    )

    expect(february.find((day) => day.dateStr === '2026-02-28')?.outcome).toBe('none')
    expect(february.find((day) => day.dateStr === '2026-02-27')?.outcome).toBe('not-scheduled')
  })

  it('bounds loaded history to the API window and navigation to start and current months', () => {
    expect(isHabitHistoryMonthLoaded(new Date(2025, 6, 1), today)).toBe(false)
    expect(isHabitHistoryMonthLoaded(new Date(2025, 7, 1), today)).toBe(true)
    expect(isHabitHistoryMonthLoaded(new Date(2026, 7, 1), today)).toBe(true)
    expect(canNavigateHabitHistoryBack(new Date(2026, 7, 1), '2026-07-03T12:00:00Z')).toBe(true)
    expect(canNavigateHabitHistoryBack(new Date(2026, 6, 1), '2026-07-03T12:00:00Z')).toBe(false)
    expect(canNavigateHabitHistoryForward(new Date(2026, 6, 1), today)).toBe(true)
    expect(canNavigateHabitHistoryForward(new Date(2026, 7, 1), today)).toBe(false)
  })

  it('shows metrics and reset copy only where the backend rules apply', () => {
    expect(shouldShowHabitMetrics({ frequencyUnit: null, isGeneral: false })).toBe(false)
    expect(shouldShowHabitMetrics({ frequencyUnit: null, isGeneral: true })).toBe(true)
    expect(shouldResetHabitChecklist({ frequencyUnit: 'Day', isFlexible: false })).toBe(true)
    expect(shouldResetHabitChecklist({ frequencyUnit: 'Day', isFlexible: true })).toBe(false)
  })

  it('derives child completion only from selected-date schedule data', () => {
    const detailChild = createMockHabit({
      id: 'child-1',
      isCompleted: true,
      scheduledDates: [],
      instances: [],
    })
    const historical = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        id: 'child-1',
        isCompleted: false,
        isLoggedInRange: true,
        scheduledDates: ['2026-08-26'],
        instances: [{ date: '2026-08-26', status: 'Completed', logId: 'log-1' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(historical.completed).toBe(true)
    expect(historical.habit.isCompleted).toBe(true)
    expect(historical.canLog).toBe(true)

    const unscoped = buildHabitDetailChildDateModel(
      detailChild,
      undefined,
      '2026-08-27',
      '2026-08-28',
    )
    expect(unscoped.completed).toBe(false)
    expect(unscoped.habit.isCompleted).toBe(false)
    expect(unscoped.canLog).toBe(false)
  })

  it.each([true, false])('makes a present monthly child read-only when not due with skipped=%s', (skipped) => {
    const schedule = makeMonthlyChildDaySchedule()
    schedule.children[0]!.isSkippedOnDate = skipped
    const { habitsById } = normalizeHabitQueryData([schedule])
    const child = habitsById.get('child-1')!
    const model = buildHabitDetailChildDateModel(child, child, '2026-11-01', '2026-11-01')
    expect(model.completed).toBe(false)
    expect(model.canLog).toBe(false)
    expect(model.completionReadOnly).toBe(true)
    expect(model).toMatchObject({ dateStatusKey: skipped ? 'habits.statusDot.skip' : 'calendar.dayCell.notScheduled' })
    const logged = habitsById.get('child-2')!
    expect(buildHabitDetailChildDateModel(logged, logged, '2026-11-01', '2026-11-01').completed).toBe(true)
    const parent = habitsById.get('habit-1')!
    expect(buildHabitDetailChildDateModel(parent, parent, '2026-11-01', '2026-11-01').canLog).toBe(true)
  })

  it('marks only pre-cutoff days unavailable in the overlapping month', () => {
    const daily = {
      ...recurring,
      createdAtUtc: '2025-01-01T12:00:00Z',
      days: [],
      frequencyUnit: 'Day',
    }
    const overlap = buildHabitHistoryMonth(
      daily,
      [log('2025-08-29')],
      new Date(2025, 7, 1),
      today,
      1,
    )

    expect(overlap.find((day) => day.dateStr === '2025-08-27')?.outcome).toBe('unavailable')
    expect(overlap.find((day) => day.dateStr === '2025-08-28')?.outcome).toBe('none')
    expect(overlap.find((day) => day.dateStr === '2025-08-29')?.outcome).toBe('full')
  })

  it('distinguishes recurring child instances from range completion', () => {
    const detailChild = createMockHabit({
      id: 'recurring-child',
      scheduledDates: ['2026-08-26'],
      instances: [],
    })
    const completedByInstance = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: false,
        instances: [{ date: '2026-08-26', status: 'Completed', logId: 'log-1' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(completedByInstance.completed).toBe(true)

    const completedByRange = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: true,
        instances: [{ date: '2026-08-25', status: 'Completed', logId: 'log-2' }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(completedByRange.completed).toBe(true)

    const incomplete = buildHabitDetailChildDateModel(
      detailChild,
      createMockHabit({
        ...detailChild,
        isLoggedInRange: false,
        instances: [{ date: '2026-08-26', status: 'Pending', logId: null }],
      }),
      '2026-08-26',
      '2026-08-28',
    )
    expect(incomplete.completed).toBe(false)
  })

  it('keeps future one-time children editable and recurring children read-only', () => {
    const oneTimeChild = createMockHabit({
      id: 'one-time-child',
      dueDate: '2026-08-29',
      frequencyUnit: null,
      frequencyQuantity: null,
      scheduledDates: ['2026-08-29'],
    })
    const oneTime = buildHabitDetailChildDateModel(
      oneTimeChild,
      oneTimeChild,
      '2026-08-29',
      '2026-08-28',
    )
    expect(oneTime.canLog).toBe(true)
    expect(oneTime.completionReadOnly).toBe(false)

    const recurringChild = createMockHabit({
      id: 'recurring-child',
      dueDate: '2026-08-29',
      scheduledDates: ['2026-08-29'],
    })
    const recurringFuture = buildHabitDetailChildDateModel(
      recurringChild,
      recurringChild,
      '2026-08-29',
      '2026-08-28',
    )
    expect(recurringFuture.canLog).toBe(false)
    expect(recurringFuture.completionReadOnly).toBe(true)

    const recurringHistory = buildHabitDetailChildDateModel(
      recurringChild,
      recurringChild,
      '2026-08-20',
      '2026-08-28',
    )
    expect(recurringHistory.canLog).toBe(false)
    expect(recurringHistory.completionReadOnly).toBe(true)
  })

  it.each(['2026-08-28', '2026-08-26'])(
    'preserves selected-date completion for a general child on %s',
    (dateStr) => {
      const generalChild = createMockHabit({
        id: 'general-child',
        frequencyUnit: null,
        frequencyQuantity: null,
        isGeneral: true,
        scheduledDates: [],
        instances: [],
      })
      const model = buildHabitDetailChildDateModel(
        generalChild,
        createMockHabit({
          ...generalChild,
          isCompleted: true,
          isLoggedInRange: false,
        }),
        dateStr,
        '2026-08-28',
      )

      expect(model.completed).toBe(true)
      expect(model.habit.isCompleted).toBe(true)
      expect(model.canLog).toBe(true)
      expect(model.completionReadOnly).toBe(false)
    },
  )

  it('preserves incomplete general child state', () => {
    const generalChild = createMockHabit({
      id: 'general-child',
      frequencyUnit: null,
      frequencyQuantity: null,
      isGeneral: true,
      isCompleted: false,
      scheduledDates: [],
      instances: [],
    })
    const model = buildHabitDetailChildDateModel(
      generalChild,
      generalChild,
      '2026-08-28',
      '2026-08-28',
    )

    expect(model.completed).toBe(false)
    expect(model.habit.isCompleted).toBe(false)
    expect(model.canLog).toBe(true)
    expect(model.completionReadOnly).toBe(false)
  })
})

describe('detail response enrichment', () => {
  it('keeps parent relationships and tags from detail ahead of cached list values', () => {
    const detail = makeEnrichedHabitDetail()
    const cached = makeHabitDetailScopedParent()
    const merged = mergeHabitDetailWithScopedHabit(detail, cached, '2026-08-28')
    expect(merged).toMatchObject({ linkedGoals: detail.linkedGoals, tags: detail.tags, slipAlertEnabled: true })
    expect(habitDetailToNormalized(detail)).toMatchObject({ linkedGoals: detail.linkedGoals, tags: detail.tags, slipAlertEnabled: true })
    expect(hasAuthoritativeHabitRelationshipState(detail, undefined, undefined)).toBe(true)
    const cleared = { ...detail, linkedGoals: [], tags: [], slipAlertEnabled: false }
    expect(mergeHabitDetailWithScopedHabit(cleared, merged, '2026-08-28')).toMatchObject({ linkedGoals: [], tags: [], slipAlertEnabled: false })
  })

  it('keeps child reminder settings and tags from detail ahead of dated list values', () => {
    const detail = makeEnrichedHabitDetail()
    const source = detail.children[0]!
    const child = normalizeHabitDetailForDrill(detail, '2026-08-28').childrenByParent.get(detail.id)![0]!
    const cached = { ...child, tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false }
    expect(buildHabitDetailChildDateModel(child, cached, '2026-08-28', '2026-08-28', source).habit).toMatchObject({
      tags: source.tags, reminderEnabled: true, reminderTimes: [15],
      scheduledReminders: source.scheduledReminders, relativeReminders: source.relativeReminders, slipAlertEnabled: true,
    })
    const cleared = { ...source, tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false }
    expect(buildHabitDetailChildDateModel(child, child, '2026-08-28', '2026-08-28', cleared).habit).toMatchObject({
      tags: [], reminderEnabled: false, reminderTimes: [], scheduledReminders: [], relativeReminders: [], slipAlertEnabled: false,
    })
  })

  it.each([undefined, null])('accepts an older response with enrichment=%s and retains cached controls', (absent) => {
    const detail = habitDetailSchema.parse({ ...makeHabitDetail(), tags: absent, linkedGoals: absent, slipAlertEnabled: absent })
    const cached = { ...makeHabitDetailScopedParent(), linkedGoals: [{ id: 'goal-1', title: 'Read' }], tags: [{ id: 'tag-1', name: 'Focus', color: '#123456' }], slipAlertEnabled: true }
    expect(mergeHabitDetailWithScopedHabit(detail, cached, '2026-08-28')).toMatchObject({ linkedGoals: cached.linkedGoals, tags: cached.tags, slipAlertEnabled: true })
    expect(hasAuthoritativeHabitRelationshipState(detail, cached, undefined)).toBe(true)
    expect(hasAuthoritativeHabitRelationshipState(detail, undefined, undefined)).toBe(false)
    expect(mergeHabitDetailWithScopedHabit(detail, undefined, '2026-08-28')).toMatchObject({ linkedGoals: [], tags: [], slipAlertEnabled: false })
    const child = normalizeHabitDetailForDrill(detail, '2026-08-28').childrenByParent.get(detail.id)![0]!
    expect(buildHabitDetailChildDateModel(child, cached, '2026-08-28', '2026-08-28', detail.children[0]).habit.tags).toEqual(cached.tags)
  })
})
