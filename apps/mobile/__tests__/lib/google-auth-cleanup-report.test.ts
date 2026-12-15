import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { captureException } from '@sentry/react-native'
import { startMobileGoogleAuth } from '@/lib/google-auth'

const secureStore = vi.hoisted(() => ({ setItemAsync: vi.fn(), deleteItemAsync: vi.fn(), getItemAsync: vi.fn() }))
vi.mock('expo-secure-store', () => secureStore)
vi.mock('@/lib/api-client', () => ({ apiClient: vi.fn() }))
vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: vi.fn(),
  WebBrowserResultType: { DISMISS: 'dismiss', CANCEL: 'cancel' },
}))
vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: () => Promise.resolve(new Uint8Array(32).fill(1)),
  digestStringAsync: (_algorithm: string, input: string) =>
    Promise.resolve(createHash('sha256').update(input).digest('base64')),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
}))

describe('mobile Google sign in cleanup', () => {
  it('reports a failed attempt cleanup and still rethrows the original error', async () => {
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID', 'web-client-id')
    const cleanupFailure = new Error('delete failed')
    secureStore.setItemAsync.mockRejectedValue(new Error('storage unavailable'))
    secureStore.deleteItemAsync.mockRejectedValue(cleanupFailure)

    await expect(startMobileGoogleAuth({})).rejects.toThrow('storage unavailable')
    expect(captureException).toHaveBeenCalledExactlyOnceWith(cleanupFailure)
  })
})
