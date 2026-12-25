import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { habitKeys } from '@orbit/shared/query'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { createMockHabit, createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import { apiCalls, clickRowMenuAction, holdSheetExit, renderHabitList, server, startHabitListApi, stopHabitListApi } from '@/__tests__/support/habit-list-api'
import { HabitRow } from '@/components/habits/habit-row'
import { useAppToastStore } from '@/stores/app-toast-store'

afterEach(cleanup)

const habit = createMockHabit({ id: 'habit-1', title: 'Read', isCompleted: false, isLoggedInRange: false })
const check = () => document.querySelector('[data-habit-check]')!
const press = () => act(() => { fireEvent.click(check().closest('button')!) })

describe('the first frame of a press on the check', () => {
  it('fills the check before the write starts and keeps it while the answer is held', async () => {
    const write = vi.fn(() => new Promise<void>(() => {}))
    render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: write }} />)

    press()
    expect(check()).toHaveAttribute('data-status', 'done')
    expect(write).not.toHaveBeenCalled()

    await waitFor(() => expect(write).toHaveBeenCalledOnce())
    expect(check()).toHaveAttribute('data-status', 'done')
  })

  it('empties the check when the write ends with no change', async () => {
    render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: () => Promise.resolve() }} />)

    press()
    expect(check()).toHaveAttribute('data-status', 'done')

    await waitFor(() => expect(check()).toHaveAttribute('data-status', 'empty'))
  })

  it('gives way to the habit that the caches answer with', () => {
    const view = render(<HabitRow habit={habit} state="empty" fillsCheckAtPress actions={{ onLog: () => new Promise<void>(() => {}) }} />)

    press()
    view.rerender(<HabitRow habit={{ ...habit }} state="empty" fillsCheckAtPress actions={{}} />)

    expect(check()).toHaveAttribute('data-status', 'empty')
  })
})

describe('the first frame of a press on a check of the habit list', () => {
  beforeEach(() => startHabitListApi())
  afterEach(stopHabitListApi)

  const checkOf = (id: string) => document.querySelector(`[data-habit-id="${id}"] [data-habit-check]`)!
  const statuses = (ids: string[]) => ids.map((id) => checkOf(id).getAttribute('data-status'))
  const pressOf = (id: string) => act(() => { fireEvent.click(checkOf(id).closest('button')!) })

  async function mountList(ids: string[]) {
    server.habits = ids.map((id, position) => createMockHabitScheduleItem({ id, title: id, position, dueDate: '2026-09-12', scheduledDates: ['2026-09-12'] }))
    const { client } = await renderHabitList()
    return () => client.getQueriesData<HabitScheduleItem[]>({ queryKey: habitKeys.lists() })
      .flatMap(([, habits]) => habits ?? []).filter((habit) => habit.isLoggedInRange).map((habit) => habit.id)
  }

  it('logs both habits of two fast presses', async () => {
    const loggedInListData = await mountList(['a', 'b'])

    pressOf('a')
    pressOf('b')
    expect(statuses(['a', 'b'])).toEqual(['done', 'done'])
    expect(loggedInListData()).toEqual([])

    await waitFor(() => expect([apiCalls('POST', API.habits.log('a')).length, apiCalls('POST', API.habits.log('b')).length]).toEqual([1, 1]))
    expect(statuses(['a', 'b'])).toEqual(['done', 'done'])
  })

  it('empties the check and shows the error toast when the request fails', async () => {
    const loggedInListData = await mountList(['a'])
    server.handleWrite = () => Response.json({ error: 'No' }, { status: 400 })

    pressOf('a')
    expect(statuses(['a'])).toEqual(['done'])
    expect(loggedInListData()).toEqual([])

    await waitFor(() => expect(statuses(['a'])).toEqual(['empty']))
    await waitFor(() => expect(useAppToastStore.getState().currentToast?.presentation).toBe('error'))
    expect(apiCalls('POST', API.habits.log('a'))).toHaveLength(1)
  })
})

describe('the first frame of a press on Skip of the habit list', () => {
  beforeEach(() => startHabitListApi())
  afterEach(stopHabitListApi)

  const rowsUnder = (heading: string) => {
    let current = ''
    return [...document.querySelectorAll<HTMLElement>('[data-row-key]')].sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index)).flatMap((row) => {
      current = row.querySelector('h2')?.textContent ?? current
      return current === heading ? [...row.querySelectorAll<HTMLElement>('[data-habit-id]')].filter((card) => !card.closest('[data-leaving]')).map((card) => card.dataset.habitId!) : []
    })
  }
  const shown = (ids: string[]) => { const today = rowsUnder('dates.today'); return ids.filter((id) => today.includes(id)) }
  const sentSkips = (ids: string[]) => ids.map((id) => apiCalls('POST', API.habits.skip(id)).length)

  async function mountList(ids: string[]) {
    server.habits = ids.map((id, position) => createMockHabitScheduleItem({ id, title: id, position, dueDate: '2026-09-12', scheduledDates: ['2026-09-12'] }))
    const { client } = await renderHabitList()
    return () => [...new Set(client.getQueryCache().findAll({ queryKey: habitKeys.lists(), type: 'active' }).flatMap((query) => (query.state.data as HabitScheduleItem[] | undefined) ?? []).filter((habit) => habit.scheduledDates.includes('2026-09-12')).map((habit) => habit.id))]
  }

  it('hides the row before the menu closes and before the request leaves, and keeps it hidden while the answer is held', async () => {
    const dueInListData = await mountList(['a'])
    server.handleWrite = () => new Promise<Response>(() => {})
    const sheet = holdSheetExit()

    await clickRowMenuAction('a', 'habits.actions.skip')
    expect(shown(['a'])).toEqual([])
    expect(dueInListData()).toEqual(['a'])
    expect(sentSkips(['a'])).toEqual([0])

    await sheet.flush()
    await waitFor(() => expect(sentSkips(['a'])).toEqual([1]))
    expect(shown(['a'])).toEqual([])
  })

  it('keeps both rows skipped after two fast presses', async () => {
    const dueInListData = await mountList(['a', 'b', 'c'])
    server.handleWrite = (request) => {
      server.habits = server.habits.map((habit) => request.path === API.habits.skip(habit.id) ? { ...habit, dueDate: '2026-09-13', scheduledDates: ['2026-09-13'] } : habit)
      return new Response(null, { status: 204 })
    }

    const sheet = holdSheetExit()

    await clickRowMenuAction('a', 'habits.actions.skip')
    expect(shown(['a', 'b', 'c'])).toEqual(['b', 'c'])
    await sheet.flush()
    await clickRowMenuAction('b', 'habits.actions.skip')
    expect(shown(['a', 'b', 'c'])).toEqual(['c'])
    await sheet.flush()

    await waitFor(() => expect(sentSkips(['a', 'b'])).toEqual([1, 1]))
    await waitFor(() => expect(dueInListData()).toEqual(['c']))
    await waitFor(() => expect(rowsUnder('dates.tomorrow')).toHaveLength(2))
    expect(shown(['a', 'b', 'c'])).toEqual(['c'])
  })

  it('shows the row again and sends no skip when the sheet closes with no skip select', async () => {
    const dueInListData = await mountList(['a', 'b'])
    const sheet = holdSheetExit()

    await clickRowMenuAction('a', 'habits.actions.skip')
    expect(shown(['a', 'b'])).toEqual(['b'])

    await act(async () => { fireEvent.keyDown(document.querySelector('[data-menu-sheet]')!, { key: 'Escape' }) })
    await sheet.flush()

    await waitFor(() => expect(shown(['a', 'b'])).toEqual(['a', 'b']))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)) })
    expect(sentSkips(['a', 'b'])).toEqual([0, 0])
    expect(dueInListData()).toEqual(['a', 'b'])
  })

  it('shows the row again with the error toast when the request fails', async () => {
    await mountList(['a'])
    server.handleWrite = () => Response.json({ error: 'No' }, { status: 400 })
    const sheet = holdSheetExit()

    await clickRowMenuAction('a', 'habits.actions.skip')
    expect(shown(['a'])).toEqual([])

    await sheet.flush()
    await waitFor(() => expect(useAppToastStore.getState().currentToast?.presentation).toBe('error'))
    await waitFor(() => expect(shown(['a'])).toEqual(['a']))
    expect(sentSkips(['a'])).toEqual([1])
  })
})
