import { API_VERSION_HEADERS } from '@/lib/api-version'
import { getServerRequestLanguage } from '@/lib/request-language'
import { NextResponse } from 'next/server'
import { getRefreshToken, clearSessionCookies } from '@/lib/auth-api'

/**
 * BFF: POST /api/auth/logout
 * Revokes the refresh session on the .NET backend and clears both cookies.
 */
export async function POST() {
  const apiBase = process.env.API_BASE ?? 'http://localhost:5000'
  const refreshToken = await getRefreshToken()

  await clearSessionCookies()

  if (refreshToken) {
    try {
      await fetch(`${apiBase}/api/auth/logout`, {
        method: 'POST',
        headers: { ...API_VERSION_HEADERS, 'Content-Type': 'application/json', 'Accept-Language': await getServerRequestLanguage() },
        body: JSON.stringify({ refreshToken }),
        signal: AbortSignal.timeout(5000),
      })
    } catch {
      // WHY: Both cookies are already cleared, so sign out must succeed when the API does not answer: https://github.com/thomasluizon/orbit-tickets/issues/2704
    }
  }

  return NextResponse.json({ success: true })
}
