import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { APPLE_OAUTH_COOKIE } from '@/lib/apple-oauth-cookie'
import { GOOGLE_OAUTH_COOKIE } from '@/lib/google-oauth-cookie'
import { isPendingCalendarConnect, readPendingState } from '@/lib/pending-oauth-state'
import { AuthCallbackContent } from './auth-callback-content'

export default async function AuthCallbackPage() {
  const cookieStore = await cookies()
  const pendingWebStates = {
    apple: readPendingState(cookieStore.get(APPLE_OAUTH_COOKIE)?.value),
    google: readPendingState(cookieStore.get(GOOGLE_OAUTH_COOKIE)?.value),
  }
  const connectsCalendar = isPendingCalendarConnect(cookieStore.get(GOOGLE_OAUTH_COOKIE)?.value)
  return <Suspense fallback={null}><AuthCallbackContent pendingWebStates={pendingWebStates} connectsCalendar={connectsCalendar} /></Suspense>
}
