import { asyncStorageEntries, fetchMock, installAuthSessionHarness, secureStoreEntries } from '@/__tests__/support/auth-session-harness'
import { describe, expect, it } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { refreshSession, useAuthStore } from '@/stores/auth-store'

installAuthSessionHarness()

const AHEAD_MS = 3 * 24 * 60 * 60 * 1000
const LIFETIME_S = 15 * 60

function tokenFromApiBehindPhone(serial: string): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  const iat = Math.floor((Date.now() - AHEAD_MS) / 1000)
  return `${encode({ alg: 'none' })}.${encode({ iat, exp: iat + LIFETIME_S, sub: 'user-1', email: 'user-1@example.com' })}.${serial}`
}

const minutesLeft = () => Math.round(((useAuthStore.getState().expiresAt ?? 0) - Date.now()) / 60_000)

describe('a phone whose clock runs 3 days ahead of the API (#3115)', () => {
  it('reads each new token as 15 minutes long at sign-in, at refresh and at the next start', async () => {
    const refreshed = tokenFromApiBehindPhone('refreshed')
    const refreshes: string[] = []
    fetchMock.mockImplementation((input: unknown) => {
      if (String(input).endsWith(API.auth.refresh)) {
        refreshes.push(String(input))
        return Promise.resolve(Response.json({ token: refreshed, refreshToken: 'refresh-2' }))
      }
      if (String(input).endsWith(API.profile.get)) return Promise.resolve(Response.json(createMockProfile({ email: 'user-1@example.com' })))
      return Promise.resolve(new Response(null, { status: 204 }))
    })

    await useAuthStore.getState().login(tokenFromApiBehindPhone('signed-in'), 'refresh-1', { userId: 'user-1', email: 'user-1@example.com', name: 'User' })
    expect(minutesLeft()).toBe(15)

    await expect(refreshSession()).resolves.toMatchObject({ status: 'refreshed' })
    expect(minutesLeft()).toBe(15)
    expect(refreshes).toHaveLength(1)

    const savedOffset = asyncStorageEntries.get('orbit:server-clock-offset')
    expect(Number(savedOffset)).toBeGreaterThanOrEqual(AHEAD_MS)
    useAuthStore.setState({ sessionPhase: 'signed-out', isAuthenticated: false, user: null, expiresAt: null })
    secureStoreEntries.set('auth_token', refreshed)
    await useAuthStore.getState().initialize()

    expect(useAuthStore.getState().isAuthenticated).toBe(true)
    expect(minutesLeft()).toBe(15)
    expect(refreshes).toHaveLength(1)
  })
})
