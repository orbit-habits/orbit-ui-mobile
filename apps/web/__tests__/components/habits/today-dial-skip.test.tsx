import { afterEach, beforeEach, expect, it } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { renderHabitList, server, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'

const TODAY = '2026-09-12'
const pending = { dueDate: TODAY, scheduledDates: [TODAY], instances: [{ date: TODAY, status: 'Pending' as const, logId: null }] }
const titles = () => [...document.querySelectorAll('[data-habit-id^="h-"] .k-txt > b')].map((title) => title.textContent)

beforeEach(() => startHabitListApi(`${TODAY}T09:00:00.000Z`))
afterEach(async () => { await stopHabitListApi() })

it('takes the habit out of the dial in the frame of the Skip press, while the write is still pending', async () => {
  server.habits = ['First', 'Second'].map((title, index) => createMockHabitScheduleItem({ id: `h-${index}`, title, ...pending }))
  server.handleWrite = () => new Promise<Response>(() => undefined)
  await renderHabitList({ view: 'today' })
  expect(titles()).toEqual(['First', 'Second'])
  await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'habits.actions.skip' })) })
  expect(titles()).toEqual(['Second'])
})
