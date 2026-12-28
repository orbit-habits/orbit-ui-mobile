import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
import en from '@orbit/shared/i18n/en.json'
vi.mock('@/lib/request-language', () => ({ getServerRequestLanguage: vi.fn().mockResolvedValue('en') }))
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'

vi.mock('@/lib/auth-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth-api')>()),
  resolveServerSession: vi.fn().mockResolvedValue({
    token: (await import('@/__tests__/helpers/auth-token')).ACCOUNT_A_ACCESS_TOKEN,
    expiresAt: null,
    refreshed: false,
  }),
}))

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const {
  createGoal,
  updateGoal,
  deleteGoal,
  updateGoalProgress,
  updateGoalStatus,
  reorderGoals,
} = await import('@/lib/actions/goals')

describe('goal server actions', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  function mockApiResponse(body: unknown, status = 200) {
    mockFetch.mockImplementation(async () => Response.json(body, { status }))
  }

  function mock204() {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 204,
      json: () => Promise.reject(new Error('No body')),
    })
  }


  describe('createGoal', () => {
    it('sends POST to /api/goals with request body', async () => {
      mockApiResponse({ id: 'goal-1' })

      const result = await createGoal({
        title: 'Learn TypeScript',
        targetValue: 100,
        unit: 'lessons',
      }, 'account-a')

      expect(result).toEqual({ id: 'goal-1' })
      expect(mockFetch).toHaveBeenCalledTimes(1)

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals')
      expect(init.method).toBe('POST')
      const body = JSON.parse(init.body)
      expect(body.title).toBe('Learn TypeScript')
      expect(body.targetValue).toBe(100)
    })

    it('reaches the API through the BFF route with the session of the cookie and the held account', async () => {
      mockApiResponse({ id: 'goal-1' })
      vi.stubGlobal('fetch', throughBffRoute(mockFetch))
      try {
        await createGoal({ title: 'Test Goal', targetValue: 100, unit: 'km' }, 'account-a', 'goal-key-1')
      } finally {
        vi.stubGlobal('fetch', mockFetch)
      }

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toMatch(/^https?:\/\/[^/]+\/api\/goals$/)
      expect(init.headers).toHaveProperty('Authorization', `Bearer ${ACCOUNT_A_ACCESS_TOKEN}`)
      expect(init.headers).toHaveProperty('Idempotency-Key', 'goal-key-1')
    })

    it('throws on non-OK response', async () => {
      mockApiResponse({ error: en.goals.form.titleRequired }, 400)

      await expect(createGoal({ title: '', targetValue: 0, unit: '' }, 'account-a')).rejects.toThrow(en.goals.form.titleRequired)
    })
  })


  describe('updateGoal', () => {
    it('sends PUT to /api/goals/:id', async () => {
      mock204()

      await updateGoal('goal-1', { title: 'Updated Goal', targetValue: 100, unit: 'km' }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals/goal-1')
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toEqual({ title: 'Updated Goal', targetValue: 100, unit: 'km' })
    })

    it('throws on server error', async () => {
      mockApiResponse({ error: 'Goal not found' }, 404)

      await expect(updateGoal('nonexistent', { title: 'X', targetValue: 50, unit: 'km' }, 'account-a')).rejects.toThrow(
        'Goal not found',
      )
    })
  })


  describe('deleteGoal', () => {
    it('sends DELETE to /api/goals/:id', async () => {
      mock204()

      await deleteGoal('goal-1', 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals/goal-1')
      expect(init.method).toBe('DELETE')
    })

    it('throws on server error', async () => {
      mockApiResponse({ error: 'Not found' }, 404)

      await expect(deleteGoal('nonexistent', 'account-a')).rejects.toThrow('Not found')
    })
  })


  describe('updateGoalProgress', () => {
    it('sends PUT to /api/goals/:id/progress', async () => {
      mock204()

      await updateGoalProgress('goal-1', { currentValue: 50 }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals/goal-1/progress')
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toEqual({ currentValue: 50 })
    })

    it('throws on non-OK response', async () => {
      mockApiResponse({ error: 'Invalid value' }, 400)

      await expect(
        updateGoalProgress('goal-1', { currentValue: -1 }, 'account-a'),
      ).rejects.toThrow('Invalid value')
    })
  })


  describe('updateGoalStatus', () => {
    it('sends PUT to /api/goals/:id/status', async () => {
      mock204()

      await updateGoalStatus('goal-1', { status: 'Completed' }, 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals/goal-1/status')
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toEqual({ status: 'Completed' })
    })

    it('throws on server error', async () => {
      mockApiResponse({ error: 'Invalid status' }, 400)

      await expect(
        updateGoalStatus('goal-1', { status: 'invalid' as never }, 'account-a'),
      ).rejects.toThrow('Invalid status')
    })
  })


  describe('reorderGoals', () => {
    it('sends PUT to /api/goals/reorder with positions', async () => {
      mock204()

      await reorderGoals([
        { id: 'goal-1', position: 1 },
        { id: 'goal-2', position: 0 },
      ], 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/goals/reorder')
      expect(init.method).toBe('PUT')
      expect(JSON.parse(init.body)).toEqual({
        positions: [
          { id: 'goal-1', position: 1 },
          { id: 'goal-2', position: 0 },
        ],
      })
    })

    it('handles empty positions array', async () => {
      mock204()

      await reorderGoals([], 'account-a')

      const [, init] = mockFetch.mock.calls[0]!
      expect(JSON.parse(init.body)).toEqual({ positions: [] })
    })
  })


  describe('error handling', () => {
    it('throws with error message from response body', async () => {
      mockApiResponse({ error: 'Goal not found' }, 404)

      await expect(deleteGoal('nonexistent', 'account-a')).rejects.toThrow('Goal not found')
    })

    it('throws with message field from response body', async () => {
      mockApiResponse({ message: 'Validation failed' }, 400)

      await expect(createGoal({ title: '', targetValue: 0, unit: '' }, 'account-a')).rejects.toThrow('Validation failed')
    })

    it('throws with status code when no error body', async () => {
      mockFetch.mockResolvedValue(new Response(null, { status: 500 }))

      await expect(deleteGoal('goal-1', 'account-a')).rejects.toThrow('500')
    })
  })
})
