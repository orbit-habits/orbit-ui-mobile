import { respondWithSession } from '@/lib/session-response'

/**
 * BFF: GET /api/auth/session
 * Resolves the current session, silently refreshing when needed,
 * and reports whether a failed refresh ended the session.
 */
export async function GET() {
  return respondWithSession(false)
}
