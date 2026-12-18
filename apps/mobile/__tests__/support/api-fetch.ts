import { vi } from 'vitest'

export interface ApiRequest {
  method: string
  path: string
  body: unknown
}

/**
 * Replaces the network under the real `apiClient` and returns what crossed it. `respond` answers
 * each request, and a 204 is the default answer.
 */
export function stubApiFetch(respond: (request: ApiRequest) => Response | Promise<Response | undefined> | undefined = () => undefined): ApiRequest[] {
  const requests: ApiRequest[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url)
    const request = { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) as unknown : null }
    requests.push(request)
    return Promise.resolve(respond(request)).then((response) => response ?? new Response(null, { status: 204 }))
  })
  return requests
}
