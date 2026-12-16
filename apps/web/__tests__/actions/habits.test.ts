import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import reminderWire from '@orbit/shared/test-support/fixtures/habit-reminder-wire.json'
import { habitDetailSchema } from '@orbit/shared/types/habit'
import en from '@orbit/shared/i18n/en.json'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { createAccountScopedHabitDetailWriteQueue, mergeHabitDetailWithScopedHabit } from '@orbit/shared/utils'
vi.mock('@/lib/request-language', () => ({ getServerRequestLanguage: vi.fn().mockResolvedValue('en') }))
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { resolveServerSessionMock } = vi.hoisted(() => ({
  resolveServerSessionMock: vi.fn(),
}))

vi.mock('@/lib/auth-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth-api')>()),
  resolveServerSession: resolveServerSessionMock,
}))

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const habitServerActions = await import('@/app/actions/habits')
const { bindServerAction, runServerAction } = await import('@/lib/client-action')
const { useAuthStore } = await import('@/stores/auth-store')

const createHabit = bindServerAction(habitServerActions.createHabit)
const updateHabit = bindServerAction(habitServerActions.updateHabit)
const deleteHabit = bindServerAction(habitServerActions.deleteHabit)
const logHabit = bindServerAction(habitServerActions.logHabit)
const skipHabit = bindServerAction(habitServerActions.skipHabit)
const undoSkipHabit = bindServerAction(habitServerActions.undoSkipHabit)
const reorderHabits = bindServerAction(habitServerActions.reorderHabits)
const duplicateHabit = bindServerAction(habitServerActions.duplicateHabit)
const bulkCreateHabits = bindServerAction(habitServerActions.bulkCreateHabits)
const bulkDeleteHabits = bindServerAction(habitServerActions.bulkDeleteHabits)

describe('habit server actions', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    useAuthStore.setState({ sessionRefreshFailed: false })
    resolveServerSessionMock.mockReset()
    resolveServerSessionMock.mockResolvedValue({
      token: ACCOUNT_A_ACCESS_TOKEN,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
  })

  function mockApiResponse(body: any, status = 200) {
    mockFetch.mockImplementation(async () => Response.json(body, { status }))
  }

  function mock204() {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 204,
      json: () => Promise.reject(new Error('No body')),
    })
  }


  it('preserves canonical reminder bytes through create, update, bulk and sub-habit saves', async () => {
    const parsed = habitDetailSchema.parse(reminderWire.HabitDetailResponse)
    const request = { title: 'Reminder', isBadHabit: false, reminderEnabled: false,
      scheduledReminders: parsed.scheduledReminders, relativeReminders: parsed.relativeReminders ?? [] }
    mockApiResponse({ id: 'new-habit' })
    await createHabit(request, 'account-a')
    mock204()
    await updateHabit('habit', request, 'account-a')
    mockApiResponse({ results: [] })
    const bulk = { habits: [{ ...request, subHabits: [request] }] }
    await bulkCreateHabits(bulk, 'account-a')
    mockApiResponse({ id: 'child' })
    await bindServerAction(habitServerActions.createSubHabit)('parent', request, 'account-a')
    const writes = mockFetch.mock.calls.map(([, init]) => init.body as string)
    expect(writes).toEqual([JSON.stringify(request), JSON.stringify(request), JSON.stringify(bulk), JSON.stringify(request)])
    for (const bytes of writes) {
      expect(bytes).toContain('"same_day"')
      expect(bytes).toContain('"day_before"')
      expect(bytes).not.toContain('SameDay')
      expect(bytes).not.toContain('DayBefore')
    }
    expect(habitDetailSchema.parse(reminderWire.HabitDetailResponse).scheduledReminders).toEqual(request.scheduledReminders)
  })

  it('transports the confirmed date contract and recurring anchor without changing task due dates', async () => {
    const response = { date: '2026-10-26', referenceDate: '2026-10-20' }
    mockApiResponse(response)
    expect(await bindServerAction(habitServerActions.interpretHabitDate)({ phrase: 'after vacation', language: 'en' }, 'account-a')).toEqual(response)
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('/api/habits/interpret-date'), expect.objectContaining({ method: 'POST', body: JSON.stringify({ phrase: 'after vacation', language: 'en' }) }))
    mockApiResponse({ id: 'new-habit' })
    await createHabit({ title: 'Read', frequencyUnit: 'Day', frequencyQuantity: 1, startDate: '2026-10-26' }, 'account-a')
    expect(JSON.parse(mockFetch.mock.lastCall![1].body)).toMatchObject({ startDate: '2026-10-26' })
    mock204()
    await updateHabit('habit', { title: 'Read', isBadHabit: false, startDate: '2026-10-26', clearEndDate: true }, 'account-a')
    expect(JSON.parse(mockFetch.mock.lastCall![1].body)).toMatchObject({ startDate: '2026-10-26', clearEndDate: true })
    await updateHabit('task', { title: 'Task', isBadHabit: false, dueDate: '2026-10-26' }, 'account-a')
    expect(JSON.parse(mockFetch.mock.lastCall![1].body)).toMatchObject({ dueDate: '2026-10-26' })
    expect(JSON.parse(mockFetch.mock.lastCall![1].body)).not.toHaveProperty('startDate')
  })

  describe('createHabit', () => {
    it('rejects a create answer without a habit id, so the person sees the save error and never silence', async () => {
      mockApiResponse({})
      await expect(createHabit({ title: 'Read' }, 'account-a')).rejects.toBeDefined()
    })

    it('returns a serializable refresh rejection for the client boundary', async () => {
      resolveServerSessionMock
        .mockResolvedValueOnce({
          token: ACCOUNT_A_ACCESS_TOKEN,
          expiresAt: null,
          refreshed: false,
          refreshFailed: false,
        })
        .mockResolvedValueOnce({
          token: null,
          expiresAt: null,
          refreshed: false,
          refreshFailed: true,
        })
      mockApiResponse({ error: 'Unauthorized' }, 401)

      const result = await habitServerActions.createHabit({ title: 'Exercise' }, 'account-a')

      const serializedResult = JSON.parse(JSON.stringify(result))
      expect(serializedResult).toEqual({
        ok: false,
        error: 'Unauthorized',
        status: 401,
        sessionRefreshFailed: true,
      })
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: () => Promise.resolve({ expiresAt: null, refreshFailed: true }),
      })
      await expect(runServerAction(Promise.resolve(serializedResult))).rejects.toThrow(
        'Unauthorized',
      )
      expect(useAuthStore.getState().sessionRefreshFailed).toBe(true)
    })

    it('sends POST to /api/habits with request body', async () => {
      mockApiResponse({ id: 'new-habit' })

      const result = await createHabit({ title: 'Exercise' }, 'account-a')

      expect(result).toEqual({ id: 'new-habit' })
      expect(mockFetch).toHaveBeenCalledTimes(1)

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits')
      expect(init.method).toBe('POST')
      expect(JSON.parse(init.body)).toEqual({ title: 'Exercise' })
    })

    it('preserves intervalWeeks in a create request', async () => {
      mockApiResponse({ id: 'new-habit' })
      await createHabit({ title: 'Exercise', intervalWeeks: 2 }, 'account-a')
      expect(JSON.parse(mockFetch.mock.calls[0]![1].body)).toMatchObject({ intervalWeeks: 2 })
    })

    it('includes auth headers', async () => {
      mockApiResponse({ id: 'new-habit' })

      await createHabit({ title: 'Test' }, 'account-a')

      const [, init] = mockFetch.mock.calls[0]!
      expect(init.headers).toHaveProperty('Authorization', `Bearer ${ACCOUNT_A_ACCESS_TOKEN}`)
    })

    it('throws on non-OK response', async () => {
      mockApiResponse({ error: en.habits.form.titleRequired }, 400)

      await expect(createHabit({ title: '' }, 'account-a')).rejects.toThrow()
    })
  })


  describe('updateHabit', () => {
    it.each([null, '08:00:00'])('serializes normalized detail through the queue and action with start time %s', async (dueTime) => {
      mockFetch.mockResolvedValue(new Response(null, { status: 204 }))
      const detail = { ...makeHabitDetail(), dueTime }
      const habit = mergeHabitDetailWithScopedHabit(detail, undefined, detail.dueDate)
      const queue = createAccountScopedHabitDetailWriteQueue(1, () => 1)
      await expect(queue.save(habit, { title: 'Read daily' }, async (request) => {
        await updateHabit(detail.id, request, 'account-a')
        return true
      })).resolves.toBe(true)
      expect(mockFetch).toHaveBeenCalledOnce()
      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain(`/api/habits/${detail.id}`)
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toMatchObject({ title: 'Read daily', dueTime, dueEndTime: null, endDate: null })
    })

    it('preserves intervalWeeks in an update request', async () => {
      mock204()
      await updateHabit('h-1', { title: 'Updated', isBadHabit: false, intervalWeeks: 2 }, 'account-a')
      expect(JSON.parse(mockFetch.mock.calls[0]![1].body)).toMatchObject({ intervalWeeks: 2 })
    })
    it('sends PUT to /api/habits/:id', async () => {
      mock204()

      await updateHabit('h-1', {
        title: 'Updated',
        isBadHabit: false,
      }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/h-1')
      expect(init.method).toBe('PUT')
    })
  })


  describe('deleteHabit', () => {
    it('sends DELETE to /api/habits/:id', async () => {
      mock204()

      await deleteHabit('h-1', 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/h-1')
      expect(init.method).toBe('DELETE')
    })

    it('throws on server error', async () => {
      mockApiResponse({ error: 'Not found' }, 404)

      await expect(deleteHabit('nonexistent', 'account-a')).rejects.toThrow()
    })
  })


  describe('logHabit', () => {
    it('sends POST to /api/habits/:id/log', async () => {
      mockApiResponse({
        logId: 'log-1',
        isFirstCompletionToday: true,
        currentStreak: 5,
      })

      const result = await logHabit('h-1', undefined, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/h-1/log')
      expect(init.method).toBe('POST')
      expect(result.logId).toBe('log-1')
    })

    it('sends date in body when provided', async () => {
      mockApiResponse({
        logId: 'log-3',
        isFirstCompletionToday: false,
        currentStreak: 1,
      })

      await logHabit('h-1', { date: '2025-01-15' }, 'account-a')

      const [, init] = mockFetch.mock.calls[0]!
      const body = JSON.parse(init.body)
      expect(body.date).toBe('2025-01-15')
    })
  })


  describe('skipHabit', () => {
    it('sends POST to /api/habits/:id/skip', async () => {
      mock204()

      await skipHabit('h-1', {}, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/h-1/skip')
      expect(init.method).toBe('POST')
    })

    it('sends date when provided', async () => {
      mock204()

      await skipHabit('h-1', { date: '2025-01-15' }, 'account-a')

      const [, init] = mockFetch.mock.calls[0]!
      const body = JSON.parse(init.body)
      expect(body.date).toBe('2025-01-15')
    })
  })


  describe('undoSkipHabit', () => {
    it('posts the receipt route and accepts the empty response', async () => {
      mock204()
      const skipId = '11111111-1111-4111-8111-111111111111'
      await expect(undoSkipHabit('h-1', skipId, 'account-a')).resolves.toBeNull()
      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain(`/api/habits/h-1/skip/${skipId}/undo`)
      expect(init.method).toBe('POST')
      expect(init.body).toBeUndefined()
    })
  })

  describe('reorderHabits', () => {
    it('sends PUT to /api/habits/reorder', async () => {
      mock204()

      await reorderHabits({
        positions: [
          { habitId: 'h-1', position: 1 },
          { habitId: 'h-2', position: 0 },
        ],
      }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/reorder')
      expect(init.method).toBe('PUT')
    })
  })


  describe('duplicateHabit', () => {
    it('sends POST to /api/habits/:id/duplicate', async () => {
      mock204()

      await duplicateHabit('h-1', 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/h-1/duplicate')
      expect(init.method).toBe('POST')
    })
  })


  describe('bulkCreateHabits', () => {
    it('sends POST to /api/habits/bulk', async () => {
      mockApiResponse({
        results: [
          { index: 0, status: 'Success', habitId: 'h-new', title: 'New', error: null, field: null },
        ],
      })

      const result = await bulkCreateHabits({
        habits: [{ title: 'New' }],
      }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/bulk')
      expect(init.method).toBe('POST')
      expect(result.results).toHaveLength(1)
    })
  })


  describe('bulkDeleteHabits', () => {
    it('sends DELETE to /api/habits/bulk', async () => {
      mockApiResponse({
        results: [
          { index: 0, status: 'Success', habitId: 'h-1', error: null },
        ],
      })

      const result = await bulkDeleteHabits(['h-1'], 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/habits/bulk')
      expect(init.method).toBe('DELETE')
      expect(result.results).toHaveLength(1)
    })
  })


  describe('error handling', () => {
    it('throws with error message from response body', async () => {
      mockApiResponse({ error: 'Habit not found' }, 404)

      await expect(logHabit('nonexistent', undefined, 'account-a')).rejects.toThrow('Habit not found')
    })

    it('throws with message field from response body', async () => {
      mockApiResponse({ message: 'Validation failed' }, 400)

      await expect(createHabit({ title: '' }, 'account-a')).rejects.toThrow('Validation failed')
    })

    it('throws with status code when no error body', async () => {
      mockFetch.mockResolvedValue(new Response(null, { status: 500 }))

      await expect(logHabit('h-1', undefined, 'account-a')).rejects.toThrow('500')
    })
  })
})
