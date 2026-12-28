import { respondWithSession } from '@/lib/session-response'

/**
 * BFF: GET /api/auth/session/refresh
 * Asks the API whether the session still lives, because a token that the API revoked still has a local expiry in the future.
 */
export async function GET() {
  return respondWithSession(true)
}
