import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockHabitScheduleItem } from '@orbit/shared/__tests__/factories'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { loadTodayInitialHabits } from '@/app/(app)/today-initial-data'
import { sessionToken } from '@/__tests__/support/session-token'

const session = vi.hoisted(() => ({ cookies: {} as Record<string, string> }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => name in session.cookies ? { value: session.cookies[name] } : undefined,
    set: () => { throw new Error('Cookies can only be modified in a Server Action or Route Handler.') },
  }),
  headers: async () => new Headers(),
}))

const api = vi.fn<(path: string) => Response>()

function habitsPage(items: HabitScheduleItem[], page = 1, totalPages = 1) {
  return Response.json({ items, page, pageSize: 50, totalCount: items.length * totalPages, totalPages })
}

const readPaths = () => api.mock.calls.map(([path]) => path)

describe('Today initial habits', () => {
  beforeEach(() => {
    api.mockReset()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00'))
    session.cookies = { auth_token: sessionToken(3600), refresh_token: 'refresh-1' }
    vi.stubGlobal('fetch', async (url: string) => { const { pathname, search } = new URL(url); return api(pathname + search) })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('preloads the same dated query used by the Today client', async () => {
    api.mockReturnValue(habitsPage([]))

    await expect(loadTodayInitialHabits(undefined, '2026-08-29')).resolves.toEqual({
      queryKey: [
        'habits',
        'list',
        {
          dateFrom: '2026-08-29',
          dateTo: '2026-08-29',
          completeDay: true,
          includeOverdue: true,
          includeGeneral: undefined,
        },
      ],
      items: [],
      totalCount: 0,
      updatedAt: Date.now(),
    })
    expect(readPaths()).toEqual(['/api/habits?dateFrom=2026-08-29&dateTo=2026-08-29&includeOverdue=true&pageSize=200'])
  })

  it('preloads the General list once when the account shows it', async () => {
    const general = createMockHabitScheduleItem({ id: 'general', isGeneral: true })
    api.mockReturnValue(habitsPage([general]))

    const initial = await loadTodayInitialHabits(undefined, '2026-08-29', true)

    expect(initial?.queryKey[2]).toMatchObject({ includeGeneral: true })
    expect(initial?.items).toEqual([general])
    expect(initial?.totalCount).toBe(1)
    expect(readPaths()).toEqual(['/api/habits?dateFrom=2026-08-29&dateTo=2026-08-29&includeOverdue=true&includeGeneral=true&pageSize=200'])
  })

  it('preloads a selected past day without overdue habits', async () => {
    api.mockReturnValue(habitsPage([]))

    await loadTodayInitialHabits('2026-08-20', '2026-08-29')

    expect(readPaths()).toEqual(['/api/habits?dateFrom=2026-08-20&dateTo=2026-08-20&pageSize=200'])
  })

  it('preloads every page before marking Today complete', async () => {
    const first = createMockHabitScheduleItem({ id: 'first' })
    const second = createMockHabitScheduleItem({ id: 'second' })
    api.mockImplementation((path) => path.includes('page=2') ? habitsPage([second], 2, 2) : habitsPage([first], 1, 2))

    const initial = await loadTodayInitialHabits(undefined, '2026-08-29')

    expect(initial?.queryKey[2]).toMatchObject({ completeDay: true })
    expect(initial?.items.map((item) => item.id)).toEqual(['first', 'second'])
    expect(initial?.totalCount).toBe(2)
    expect(api).toHaveBeenCalledTimes(2)
  })

  it('leaves the client query in charge when the preload fails', async () => {
    api.mockReturnValue(Response.json({ error: 'unavailable' }, { status: 503 }))

    await expect(loadTodayInitialHabits(undefined, '2026-08-29')).resolves.toBeNull()
  })

  it.each([
    { state: 'has 30 seconds left', secondsLeft: 30, reads: ['/api/habits?dateFrom=2026-08-29&dateTo=2026-08-29&includeOverdue=true&pageSize=200'] },
    { state: 'expired', secondsLeft: -60, reads: [] },
  ])('never spends the refresh token when the access token $state', async ({ secondsLeft, reads }) => {
    session.cookies.auth_token = sessionToken(secondsLeft)
    api.mockImplementation(() => habitsPage([]))

    const initial = await loadTodayInitialHabits(undefined, '2026-08-29')

    expect(readPaths()).toEqual(reads)
    expect(readPaths()).not.toContain(API.auth.refresh)
    expect(initial?.items).toEqual(reads.length ? [] : undefined)
  })
})
