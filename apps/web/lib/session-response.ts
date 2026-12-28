import { NextResponse } from 'next/server'
import { getAccountIdFromToken, resolveServerSession } from '@/lib/auth-api'

/** The answer of the session routes: the expiry and the account of an active session, or whether a failed refresh ended it. */
export async function respondWithSession(forceRefresh: boolean) {
  try {
    const session = await resolveServerSession({ forceRefresh })
    if (!session.token || !session.expiresAt) {
      return NextResponse.json(
        { expiresAt: null, userId: null, refreshFailed: session.refreshFailed === true },
        { status: 401 },
      )
    }

    return NextResponse.json({
      expiresAt: session.expiresAt,
      userId: getAccountIdFromToken(session.token),
      refreshFailed: false,
    })
  } catch {
    return NextResponse.json(
      { expiresAt: null, userId: null, refreshFailed: false },
      { status: 500 },
    )
  }
}
