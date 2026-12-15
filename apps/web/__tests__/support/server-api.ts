import { vi } from 'vitest'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'

export interface UpstreamRequest {
  method: string
  path: string
  body: unknown
}

/** The cookie jar that a test hands to its `next/headers` mock: signed in as one account. */
export function signedInCookies(accountId: string) {
  return { get: (name: string) => (name === 'auth_token' ? { value: makeAccessToken(accountId) } : undefined), set: () => undefined, delete: () => undefined }
}

/**
 * Replaces the network under a real Server Action and returns what crossed it. `respond` answers
 * each request, and a 204 is the default answer.
 */
export function stubUpstream(respond: (request: UpstreamRequest) => Response | Promise<Response | undefined> | undefined = () => undefined): UpstreamRequest[] {
  const requests: UpstreamRequest[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    const request = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null }
    requests.push(request)
    return Promise.resolve(respond(request)).then((response) => response ?? new Response(null, { status: 204 }))
  })
  return requests
}
