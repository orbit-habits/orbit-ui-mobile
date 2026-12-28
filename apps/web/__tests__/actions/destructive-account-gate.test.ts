import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'

const { mockCookieStore } = vi.hoisted(() => ({
  mockCookieStore: {
    get: vi.fn(),
    set: vi.fn(),
  },
}))

vi.mock('next/headers', () => ({
  headers: async () => new Headers(),
  cookies: () => Promise.resolve(mockCookieStore),
}))

const mockFetch = vi.fn()
// WHY: a habit and a goal change leaves the browser for the BFF route, which holds the account guard, https://github.com/orbit-habits/orbit-tickets/issues/3167
vi.stubGlobal('fetch', throughBffRoute(mockFetch))

const { confirmDeletion } = await import('@/lib/actions/auth')
const { revokeApiKey } = await import('@/lib/actions/api-keys')
const { deleteGoal } = await import('@/lib/actions/goals')
const { deleteHabit } = await import('@/lib/actions/habits')

const ACCOUNT_CLAIM = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'

function encodeJwtSegment(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function holdCookieForAccount(accountId: string): void {
  mockCookieStore.get.mockImplementation((name: string) =>
    name === 'auth_token' ? { value: makeAccessToken(accountId) } : undefined,
  )
}


const destructiveWrites = [
  ['delete the account', () => confirmDeletion('123456', 'account-a'), API.auth.confirmDeletion],
  ['delete a habit', () => deleteHabit('habit-1', 'account-a'), API.habits.delete('habit-1')],
  ['delete a goal', () => deleteGoal('goal-1', 'account-a'), API.goals.delete('goal-1')],
  ['revoke an API key', () => revokeApiKey('key-1', 'account-a'), API.apiKeys.delete('key-1')],
] as const

describe('a destructive write formed under a replaced account', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockFetch.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })))
    mockCookieStore.get.mockReset()
  })

  it.each(destructiveWrites)(
    'refuses to %s once the cookie holds account B',
    async (_name, runWrite) => {
      holdCookieForAccount('account-b')

      await expect(runWrite()).rejects.toMatchObject({
        status: 409,
        code: 'ACCOUNT_CHANGED',
      })

      expect(mockFetch).not.toHaveBeenCalled()
    },
  )

  it.each(destructiveWrites)(
    'sends the request to %s while the cookie still holds the account that formed it',
    async (_name, runWrite, path) => {
      holdCookieForAccount('account-a')

      await runWrite()

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const [url] = mockFetch.mock.calls[0] as [string]
      expect(url).toContain(path)
    },
  )

  it('sends a delete when the intent names no account', async () => {
    holdCookieForAccount('account-b')

    await deleteHabit('habit-1', null)

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url] = mockFetch.mock.calls[0] as [string]
    expect(url).toContain(API.habits.delete('habit-1'))
  })

  it.each(destructiveWrites)('refuses to %s when the auth cookie cannot be read as an account token', async (_name, runWrite) => {
    mockCookieStore.get.mockImplementation((name: string) =>
      name === 'auth_token' ? { value: 'not-a-jwt' } : undefined,
    )

    await expect(runWrite()).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_CHANGED' })

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it.each(destructiveWrites)('refuses to %s when a live cookie token has no account claim', async (_name, runWrite) => {
    const token = `${encodeJwtSegment({ alg: 'HS256' })}.${encodeJwtSegment({ exp: Math.floor(Date.now() / 1000) + 3600 })}.signature`
    mockCookieStore.get.mockImplementation((name: string) => name === 'auth_token' ? { value: token } : undefined)

    await expect(runWrite()).rejects.toMatchObject({ status: 409, code: 'ACCOUNT_CHANGED' })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('keeps a missing session unauthorized when the intent names an account', async () => {
    await expect(deleteHabit('habit-1', 'account-a')).rejects.toMatchObject({ status: 401 })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('keeps an expired cookie unauthorized when it still names the intended account', async () => {
    const token = `${encodeJwtSegment({ alg: 'HS256' })}.${encodeJwtSegment({ exp: 1, [ACCOUNT_CLAIM]: 'account-a' })}.signature`
    mockCookieStore.get.mockImplementation((name: string) => name === 'auth_token' ? { value: token } : undefined)
    await expect(deleteHabit('habit-1', 'account-a')).rejects.toMatchObject({ status: 401 })
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('reports the refused account deletion as a failure rather than as a wrong code', async () => {
    holdCookieForAccount('account-b')

    await expect(confirmDeletion('123456', 'account-a')).rejects.toThrow(
      'The signed in account changed before this request ran',
    )
  })
})
