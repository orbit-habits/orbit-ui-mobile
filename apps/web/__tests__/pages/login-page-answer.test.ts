import { afterEach, expect, it, vi } from 'vitest'
import { fetchAuthEndpoint } from '@/app/(auth)/login/login-form-helpers'

afterEach(() => { vi.unstubAllGlobals() })

it('takes a page in place of the answer as a failure of the sign-in, and the true answer as a success', async () => {
  const send = () => fetchAuthEndpoint('/api/auth/send-code', { email: 'alex@example.com', language: 'pt-BR' })
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>Bad gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })))
  await expect(send()).rejects.toMatchObject({ status: 502 })
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ success: true })))
  await expect(send()).resolves.toEqual({ success: true })
})
