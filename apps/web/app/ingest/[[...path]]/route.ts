const CLIENT_CLOSED_REQUEST = 499
const POSTHOG_PATH_PREFIXES = [
  '/e/', '/s/', '/i/', '/flags/', '/static/', '/array/',
  '/api/surveys/', '/api/early_access_features/', '/api/product_tours/',
  '/api/web_experiments/', '/api/conversations/v1/widget/',
]
const POSTHOG_ORIGINS = {
  api: process.env.NEXT_PUBLIC_FACTORY_ANALYTICS ?? 'https://us.i.posthog.com',
  assets: 'https://us-assets.i.posthog.com',
}

function endToEndHeaders(original: Headers): Headers {
  const headers = new Headers(original)
  const connectionHeaders = headers.get('connection')?.split(',').map(header => header.trim()) ?? []
  for (const header of [...connectionHeaders, 'connection', 'keep-alive', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'content-length']) {
    headers.delete(header)
  }
  return headers
}

function fetchDecodedBodyHeaders(upstream: Headers): Headers {
  const headers = endToEndHeaders(upstream)
  headers.delete('content-encoding')
  return headers
}

function postHogDestination(requestUrl: string): URL | null {
  const { pathname, search } = new URL(requestUrl)
  if (!pathname.startsWith('/ingest/')) return null
  const path = pathname.slice('/ingest'.length)
  if (!POSTHOG_PATH_PREFIXES.some(prefix => path.startsWith(prefix)) || /%(?:2f|5c|25)/i.test(path)) return null
  const origin = path.startsWith('/static/') || path.startsWith('/array/')
    ? POSTHOG_ORIGINS.assets
    : POSTHOG_ORIGINS.api
  const destination = new URL(origin)
  destination.pathname = path
  destination.search = search
  return destination
}

async function forwardPostHog(request: Request): Promise<Response> {
  const url = postHogDestination(request.url)
  if (!url) return new Response(null, { status: 404 })
  const headers = endToEndHeaders(request.headers)
  headers.set('host', url.hostname)
  headers.set('accept-encoding', 'gzip, deflate, br')
  headers.delete('cookie')
  headers.delete('authorization')
  headers.delete('x-nonce')
  headers.delete('content-security-policy')
  const options: RequestInit & { duplex: 'half' } = {
    method: request.method,
    headers,
    body: request.body,
    signal: request.signal,
    redirect: 'manual',
    cache: 'no-store',
    duplex: 'half',
  }
  let upstream: Response
  try {
    upstream = await fetch(url, options)
  } catch (error) {
    if (request.signal.aborted) return new Response(null, { status: CLIENT_CLOSED_REQUEST })
    throw error
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: fetchDecodedBodyHeaders(upstream.headers),
  })
}

export { forwardPostHog as GET, forwardPostHog as POST, forwardPostHog as HEAD, forwardPostHog as OPTIONS }
