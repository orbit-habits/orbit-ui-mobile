import { NextRequest } from 'next/server'

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

/**
 * The network of a browser tab: a request to `/api/...` runs the real BFF route of the web server, and the route reaches the API through `upstream`.
 * A test of a browser change then asserts what the route does with it, as in production. With `writesOnly`, a read goes straight to `upstream`.
 */
export function throughBffRoute(upstream: Fetch, { writesOnly = false }: { writesOnly?: boolean } = {}): Fetch {
  const loading = import('@/app/api/[...path]/route')
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() as (typeof METHODS)[number]
    if (!url.startsWith('/api/') || (writesOnly && method === 'GET')) return upstream(input, init)
    const route = await loading
    const address = new URL(url, 'http://localhost:3000')
    const request = new NextRequest(address, { method, headers: init?.headers, body: init?.body ?? null, ...(init?.signal ? { signal: init.signal } : {}) })
    const path = address.pathname.replace(/^\/api\//, '').split('/')
    return route[method](request, { params: Promise.resolve({ path }) })
  }
}
