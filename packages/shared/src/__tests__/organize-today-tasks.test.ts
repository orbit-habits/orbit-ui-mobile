import { describe, expect, it } from 'vitest'
import { createMockHabit } from './factories'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import {
  MIN_LOOSE_TASKS_TO_ORGANIZE,
  countLooseOpenTodayTasks,
  shouldShowOrganizeTodayTasks,
} from '../utils/organize-today-tasks'

const TODAY = '2026-12-26'

function makeTask(id: string, overrides: Parameters<typeof createMockHabit>[0] = {}) {
  return createMockHabit({
    id,
    title: `Task ${id}`,
    frequencyUnit: null,
    frequencyQuantity: null,
    isGeneral: false,
    isBadHabit: false,
    isCompleted: false,
    isLoggedInRange: false,
    dueDate: TODAY,
    parentId: null,
    ...overrides,
  })
}

describe('organize-today-tasks', () => {
  it('defines matching button and prompt copy in English and Brazilian Portuguese', () => {
    expect(en.today.organizeTasks).toEqual({
      action: 'Organize tasks',
      prompt: "Organize today's tasks into as few items as possible.",
    })
    expect(ptBR.today.organizeTasks).toEqual({
      action: 'Organizar tarefas',
      prompt: 'Organize minhas tarefas de hoje no menor número de itens possível.',
    })
  })

  it('counts only open one-time dated tasks due today or overdue that have no parent', () => {
    const habits = [
      makeTask('t1'),
      makeTask('t2', { dueDate: '2026-12-24', isOverdue: true }),
      makeTask('t3'),
      makeTask('t4'),
      makeTask('t5'),
      makeTask('child', { parentId: 'group-1' }),
      makeTask('future', { dueDate: '2026-12-27', isOverdue: false }),
      makeTask('general', { isGeneral: true }),
      makeTask('bad', { isBadHabit: true }),
      makeTask('done', { isCompleted: true }),
      makeTask('logged', { isLoggedInRange: true }),
      makeTask('skipped', { isSkippedOnDate: true }),
      makeTask('daily', { frequencyUnit: 'Day', frequencyQuantity: 1 }),
    ]

    expect(countLooseOpenTodayTasks(habits, TODAY)).toBe(MIN_LOOSE_TASKS_TO_ORGANIZE)
    expect(countLooseOpenTodayTasks(habits, TODAY, new Set(['t5']))).toBe(4)
  })

  it('shows the button only on Today on the current date when at least 5 loose open tasks exist', () => {
    const fiveTasks = ['1', '2', '3', '4', '5'].map((id) => makeTask(id))
    const base = {
      activeView: 'today' as const,
      dateStr: TODAY,
      today: TODAY,
      isSelectMode: false,
      isFiltering: false,
      inDrill: false,
      hasFetched: true,
      showLoadError: false,
      habits: fiveTasks,
    }

    expect(shouldShowOrganizeTodayTasks(base)).toBe(true)
    expect(shouldShowOrganizeTodayTasks({
      ...base,
      habits: undefined,
      habitsById: new Map(fiveTasks.map((task) => [task.id, task])),
    })).toBe(true)
    expect(shouldShowOrganizeTodayTasks({ ...base, habits: undefined })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, habits: fiveTasks.slice(0, 4) })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, activeView: 'all' })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, activeView: 'general' })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, dateStr: '2026-12-25' })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, dateStr: '2026-12-27' })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, isSelectMode: true })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, isFiltering: true })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, inDrill: true })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, hasFetched: false })).toBe(false)
    expect(shouldShowOrganizeTodayTasks({ ...base, showLoadError: true })).toBe(false)
  })
})
