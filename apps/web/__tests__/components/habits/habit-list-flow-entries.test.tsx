import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { clickRowMenuAction, renderHabitList, server, startHabitListApi, stopHabitListApi, unexpectedRequests } from '@/__tests__/support/habit-list-api'

const TODAY = '2026-09-12'
const arrive = () => act(async () => { await vi.dynamicImportSettled() })
const flow = () => document.querySelector('[data-flow-screen]')

beforeEach(() => {
  startHabitListApi(`${TODAY}T09:00:00.000Z`)
  server.handleRead = (req) => ['/api/goals', '/api/tags', '/api/checklist-templates', '/api/notifications/subscriptions'].includes(req.path) ? Response.json(req.path === '/api/goals' ? { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 } : []) : undefined
  server.habits = [createMockHabitScheduleItem({ id: 'h-1', title: 'Run', dueDate: TODAY, scheduledDates: [TODAY], instances: [{ date: TODAY, status: 'Pending', logId: null }] })]
})
afterEach(async () => { await stopHabitListApi(); expect(unexpectedRequests).toEqual([]) })

describe('the entries of the row menu open the guided flow', () => {
  it('opens the edit flow on the sentence of the habit from Edit', async () => {
    await renderHabitList()
    expect(flow()).toBeNull()
    await clickRowMenuAction('h-1', 'common.edit')
    await arrive()
    await waitFor(() => expect(flow()).not.toBeNull())
    await waitFor(() => expect(document.querySelectorAll('[data-flow-screen] [data-sentence-word]').length).toBeGreaterThan(0))
  })

  it('opens the create flow on the question of the name from Add sub-habit', async () => {
    await renderHabitList()
    await clickRowMenuAction('h-1', 'habits.actions.addSubHabit')
    await arrive()
    await waitFor(() => expect(flow()).not.toBeNull())
    expect(await screen.findByLabelText('habits.flow.what.label')).toBeInTheDocument()
  })
})
