import { ACCOUNT_A_ACCESS_TOKEN } from '@/__tests__/helpers/auth-token'
vi.mock('@/lib/request-language', () => ({ getServerRequestLanguage: vi.fn().mockResolvedValue('en') }))
import { describe, it, expect, vi, beforeEach } from 'vitest'

const resolveServerSession = vi.hoisted(() => vi.fn())

vi.mock('@/lib/auth-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth-api')>()),
  resolveServerSession,
}))

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const { requestDeletion, confirmDeletion } = await import(
  '@/lib/actions/auth'
)
const { confirmDeletion: confirmDeletionAction } = await import(
  '@/app/actions/auth'
)

describe('auth server actions', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    resolveServerSession.mockReset()
    resolveServerSession.mockResolvedValue({
      token: ACCOUNT_A_ACCESS_TOKEN,
      expiresAt: null,
      refreshed: false,
      refreshFailed: false,
    })
  })

  it('preserves upgrade-required status during confirmation', async () => {
    mockFetch.mockResolvedValue(new Response(null, { status: 426 }))
    await expect(confirmDeletionAction('123456', 'account-a')).resolves.toMatchObject({ ok: false, status: 426 })
  })

  function mockApiResponse(body: unknown, status = 200) {
    mockFetch.mockImplementation(async () => Response.json(body, { status }))
  }

  describe('requestDeletion', () => {
    it('sends POST to /api/auth/request-deletion', async () => {
      mockApiResponse({ message: 'Deletion code sent' })

      await requestDeletion('account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/auth/request-deletion')
      expect(init.method).toBe('POST')
    })

    it('includes auth headers', async () => {
      mockApiResponse({ message: 'Deletion code sent' })

      await requestDeletion('account-a')

      const [, init] = mockFetch.mock.calls[0]!
      expect(init.headers).toHaveProperty('Authorization', `Bearer ${ACCOUNT_A_ACCESS_TOKEN}`)
    })

    it('throws on server error', async () => {
      mockApiResponse({ error: 'Not authenticated' }, 401)

      await expect(requestDeletion('account-a')).rejects.toThrow('Not authenticated')
    })

    it('throws on rate limit', async () => {
      mockApiResponse({ error: 'Too many requests' }, 429)

      await expect(requestDeletion('account-a')).rejects.toThrow('Too many requests')
    })
  })


  describe('confirmDeletion', () => {
    it('sends POST to /api/auth/confirm-deletion with code', async () => {
      mockApiResponse({
        message: 'Account deactivated',
        scheduledDeletionAt: '2025-02-15T00:00:00Z',
      })

      const result = await confirmDeletion('123456', 'account-a')

      const [url, init] = mockFetch.mock.calls[0]!
      expect(url).toContain('/api/auth/confirm-deletion')
      expect(init.method).toBe('POST')
      expect(JSON.parse(init.body)).toEqual({ code: '123456' })
      expect(result).toEqual({
        success: true,
        response: {
          message: 'Account deactivated',
          scheduledDeletionAt: '2025-02-15T00:00:00Z',
        },
      })
    })

    it('includes auth headers', async () => {
      mockApiResponse({
        message: 'Account deactivated',
        scheduledDeletionAt: '2025-02-15T00:00:00Z',
      })

      await confirmDeletion('123456', 'account-a')

      const [, init] = mockFetch.mock.calls[0]!
      expect(init.headers).toHaveProperty('Authorization', `Bearer ${ACCOUNT_A_ACCESS_TOKEN}`)
    })

    it('returns a serializable failure for a bodyless success response', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 204,
        json: () => Promise.reject(new Error('No body')),
      })

      await expect(confirmDeletion('123456', 'account-a')).resolves.toEqual({
        success: false,
        errorCode: 'INVALID_RESPONSE_SCHEMA',
        remaining: null,
        attemptsLeft: null,
        retryAfterSeconds: null,
      })
    })

    it('returns the backend discriminator for an invalid code', async () => {
      mockApiResponse({
        error: 'Invalid code',
        errorCode: 'INVALID_VERIFICATION_CODE',
      }, 400)

      await expect(confirmDeletion('000000', 'account-a')).resolves.toEqual({
        success: false,
        errorCode: 'INVALID_VERIFICATION_CODE',
        remaining: null,
        attemptsLeft: null,
        retryAfterSeconds: null,
      })
    })

    it('returns the tries left of the code and the wait of the address that the API names', async () => {
      mockApiResponse({ error: 'That code is not correct. Remaining attempts: 0', errorCode: 'INVALID_VERIFICATION_CODE', attemptsLeft: 0 }, 400)
      await expect(confirmDeletion('000000', 'account-a')).resolves.toEqual({
        success: false, errorCode: 'INVALID_VERIFICATION_CODE', remaining: 0, attemptsLeft: 0, retryAfterSeconds: null,
      })

      mockApiResponse({ error: 'Too many wrong codes. Wait 40 min.', errorCode: 'TOO_MANY_ATTEMPTS', retryAfterSeconds: 2_400 }, 400)
      await expect(confirmDeletion('000000', 'account-a')).resolves.toEqual({
        success: false, errorCode: 'TOO_MANY_ATTEMPTS', remaining: null, attemptsLeft: null, retryAfterSeconds: 2_400,
      })
    })

    it('returns a generic serializable result on server error', async () => {
      mockApiResponse({ error: 'Internal error' }, 500)

      await expect(confirmDeletion('123456', 'account-a')).resolves.toEqual({
        success: false,
        errorCode: null,
        remaining: null,
        attemptsLeft: null,
        retryAfterSeconds: null,
      })
    })

    it('preserves a definitive refresh rejection for the client boundary', async () => {
      resolveServerSession.mockResolvedValue({
        token: null,
        expiresAt: null,
        refreshed: false,
        refreshFailed: true,
      })

      await expect(confirmDeletionAction('123456', 'account-a')).resolves.toEqual({
        ok: false,
        error: 'Unauthorized',
        status: 401,
        sessionRefreshFailed: true,
      })
    })
  })


  describe('error handling', () => {
    it('throws with error message from response body', async () => {
      mockApiResponse({ error: 'Forbidden' }, 403)

      await expect(requestDeletion('account-a')).rejects.toThrow('Forbidden')
    })

    it('returns a generic result for a failure with only a message', async () => {
      mockApiResponse({ message: 'Validation failed' }, 400)

      await expect(confirmDeletion('', 'account-a')).resolves.toEqual({
        success: false,
        errorCode: null,
        remaining: null,
        attemptsLeft: null,
        retryAfterSeconds: null,
      })
    })

    it('throws with status code when no error body', async () => {
      mockFetch.mockResolvedValue(new Response(null, { status: 500 }))

      await expect(requestDeletion('account-a')).rejects.toThrow('500')
    })
  })
})
