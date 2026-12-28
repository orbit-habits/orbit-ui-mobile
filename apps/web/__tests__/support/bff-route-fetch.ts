import { NextRequest } from 'next/server'

type Fetch = (input: string, init?: RequestInit) => Promise<Response>
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

/**
 * The network of a browser tab: a request to `/api/...` runs the real BFF route of the web server, and the route reaches the API through `upstream`.
 * A test of a browser change then asserts what the route does with it, as in production.
 */
export function throughBffRoute(upstream: Fetch): Fetch {
  return async (input, init) => {
    const url = String(input)
    if (!url.startsWith('/api/')) return upstream(url, init)
    const route = await import('@/app/api/[...path]/route')
    const method = (init?.method ?? 'GET').toUpperCase() as (typeof METHODS)[number]
    const address = new URL(url, 'http://localhost:3000')
    const request = new NextRequest(address, { method, headers: init?.headers, body: init?.body ?? null, ...(init?.signal ? { signal: init.signal } : {}) })
    const path = address.pathname.replace(/^\/api\//, '').split('/')
    return route[method](request, { params: Promise.resolve({ path }) })
  }
}
