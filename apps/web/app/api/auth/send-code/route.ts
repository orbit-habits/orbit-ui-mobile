import { API_VERSION_HEADERS } from '@/lib/api-version'
import { resolveSystemLocale } from '@orbit/shared/utils'
import { NextResponse, type NextRequest } from 'next/server'
import { sendCodeRequestSchema } from '@orbit/shared/types/auth'
import { buildBffForwardingHeaders, buildSmokeBypassHeaders } from '@/app/api/_utils/bff-forwarding'
import {
  buildAuthErrorPayload,
  buildRequestIdResponseHeaders,
  isPageAnswer,
  ORBIT_REQUEST_ID_HEADER,
  resolveRequestId,
  resolveResponseRequestId,
} from '@/lib/auth-proxy'

/**
 * BFF: POST /api/auth/send-code
 * Proxies to .NET backend. Rate limiting is enforced by the backend.
 */
export async function POST(request: NextRequest) {
  const apiBase = process.env.API_BASE ?? 'http://localhost:5000'
  const requestId = resolveRequestId(request.headers.get(ORBIT_REQUEST_ID_HEADER))
  const responseHeaders = buildRequestIdResponseHeaders(requestId)

  try {
    const parsed = sendCodeRequestSchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', requestId },
        { status: 400, headers: responseHeaders },
      )
    }
    const body = parsed.data

    const url = `${apiBase}/api/auth/send-code`

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        ...buildBffForwardingHeaders(request),
        ...buildSmokeBypassHeaders(request),
        'Content-Type': 'application/json', 'Accept-Language': resolveSystemLocale(body.language),
        [ORBIT_REQUEST_ID_HEADER]: requestId,
        ...API_VERSION_HEADERS,
      },
      body: JSON.stringify(body),
    })

    const data: unknown = await response.json().catch(() => null)
    const backendRequestId = resolveResponseRequestId(response, requestId)
    responseHeaders.set(ORBIT_REQUEST_ID_HEADER, backendRequestId)

    if (!response.ok || isPageAnswer(response)) {
      return NextResponse.json(buildAuthErrorPayload(data, backendRequestId), {
        status: response.ok ? 502 : response.status,
        headers: responseHeaders,
      })
    }

    return NextResponse.json(data, {
      headers: responseHeaders,
    })
  } catch {
    return NextResponse.json(
      {
        error: 'Authentication failed',
        requestId,
      },
      {
        status: 500,
        headers: responseHeaders,
      },
    )
  }
}
