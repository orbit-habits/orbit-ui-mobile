import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { renderHabitList, server, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'

const TODAY = '2026-09-12'
const ids = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const
const habit = (place: 0 | 1, extra: Parameters<typeof createMockHabitScheduleItem>[0] = {}) => createMockHabitScheduleItem({ id: ids[place], title: `Habit ${place}`, position: place, dueDate: TODAY, scheduledDates: [TODAY], instances: [{ date: TODAY, status: 'Pending', logId: null }], ...extra })
const facts = (id: string) => [...document.querySelectorAll(`[data-habit-id="${id}"] [data-fact]`)].map((fact) => [fact.getAttribute('data-fact'), fact.textContent])

beforeEach(() => startHabitListApi(`${TODAY}T09:00:00.000Z`))
afterEach(async () => { Reflect.deleteProperty(navigator, 'onLine'); await stopHabitListApi() })

describe('the quiet line of a habit on the wheel', () => {
  it('shows the count of the checklist and the description, in front and away', async () => {
    server.habits = [0, 1].map((place) => habit(place as 0 | 1, { description: '**Round** the park', checklistItems: [{ text: 'Shoes', isChecked: true }, { text: 'Keys', isChecked: false }] }))
    await renderHabitList({ view: 'today' })
    await waitFor(() => expect(facts(ids[0])).toHaveLength(2))
    for (const id of ids) expect(facts(id)).toEqual([['checklist', expect.stringContaining('1/2')], ['description', 'Round the park']])
  })

  it('shows the clean days of a habit to avoid, and the slip in their place at the press', async () => {
    server.habits = [habit(0, { isBadHabit: true, cleanDays: 12 }), habit(1)]
    await renderHabitList({ view: 'today', showCompleted: true })
    await waitFor(() => expect(facts(ids[0])).toEqual([['clean', 'today.dial.cleanDays({"count":12})']]))
    fireEvent.click(document.querySelector(`[data-habit-id="${ids[0]}"] [data-habit-row-control="check"]`)!)
    expect(facts(ids[0])[0]).toEqual(['slip', 'habits.statusDot.bad'])
  })

  it('shows a slip that the server already holds, and its circle takes the slip back', async () => {
    server.habits = [habit(0, { isBadHabit: true, cleanDays: 0, isLoggedInRange: true, scheduledDates: [], instances: [{ date: TODAY, status: 'Completed', logId: 'slip-1' }] }), habit(1)]
    await renderHabitList({ view: 'today', showCompleted: true })
    await waitFor(() => expect(facts(ids[0])[0]).toEqual(['slip', 'habits.statusDot.bad']))
    expect(document.querySelector(`[data-habit-id="${ids[0]}"] [data-habit-row-control="check"]`)).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('"Add sub-habit" on the wheel with no connection', () => {
  const add = async () => {
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'habits.actions.more' })) })
    await waitForLazyContent()
    await act(async () => { fireEvent.click(await screen.findByRole('menuitem', { name: 'habits.actions.addSubHabit' })) })
  }

  it('says why nothing opens, and only while that habit is in front', async () => {
    server.habits = [habit(0), habit(1)]
    await renderHabitList({ view: 'today' })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    act(() => { window.dispatchEvent(new Event('offline')) })
    expect(screen.queryByText('offline.create.reason')).toBeNull()
    await add()
    expect(screen.getByText('offline.create.reason')).toBeVisible()
    fireEvent.click(document.querySelector(`[data-habit-id="${ids[1]}"] [data-dial-open]`)!)
    await waitFor(() => expect(screen.queryByText('offline.create.reason')).toBeNull())
  })

  it('takes the reason away when the connection is back', async () => {
    server.habits = [habit(0)]
    await renderHabitList({ view: 'today' })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    act(() => { window.dispatchEvent(new Event('offline')) })
    await add()
    expect(screen.getByText('offline.create.reason')).toBeVisible()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(screen.queryByText('offline.create.reason')).toBeNull())
  })
})
