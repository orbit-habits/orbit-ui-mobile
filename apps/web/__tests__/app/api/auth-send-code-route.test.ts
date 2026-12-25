import { expectApiVersion2Requests } from '@/__tests__/support/api-version'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST } from '@/app/api/auth/send-code/route'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function makeRequest(body: unknown) {
  return new NextRequest('http://localhost:3000/api/auth/send-code', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const validBody = { email: 'alex@example.com', language: 'en' }

describe('send-code BFF route', () => {
  beforeEach(() => {
    mockFetch.mockReset()
  })

  it('forwards a valid body to the backend and returns its payload', async () => {
    const protectedBody = { ...validBody, turnstileToken: 'send-token' }
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const response = await POST(makeRequest(protectedBody))

    expect(response.status).toBe(200)
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:5000/api/auth/send-code',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(protectedBody),
      }),
    )
  })

  it('forwards the widget token unchanged', async () => {
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }))
    const protectedBody = { ...validBody, turnstileToken: 'fresh-token' }
    await POST(makeRequest(protectedBody))
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:5000/api/auth/send-code',
      expect.objectContaining({ body: JSON.stringify(protectedBody) }))
  })

  it('answers a failure when a page comes in place of the answer, so nobody waits for a code that was not sent', async () => {
    mockFetch.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
    const response = await POST(makeRequest(validBody))
    expect(response.status).toBe(502)
    expect(await response.json()).toMatchObject({ error: 'Authentication failed' })
  })

  it('rejects a malformed body with 400 before forwarding', async () => {
    const response = await POST(makeRequest({ email: 123 }))

    expect(response.status).toBe(400)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('passes through a backend rate-limit error', async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: 'Please wait', errorCode: 'RATE_LIMITED' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const response = await POST(makeRequest(validBody))
    const json = await response.json()

    expect(response.status).toBe(429)
    expect(json.errorCode).toBe('RATE_LIMITED')
  })

  it('returns a generic 500 when the upstream throws', async () => {
    mockFetch.mockRejectedValue(new Error('dns failure detail'))

    const response = await POST(makeRequest(validBody))
    const json = await response.json()

    expect(response.status).toBe(500)
    expect(json.error).toBe('Authentication failed')
    expect(JSON.stringify(json)).not.toContain('dns failure detail')
  })
})

afterEach(() => expectApiVersion2Requests(mockFetch.mock.calls))
