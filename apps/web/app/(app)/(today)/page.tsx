import { cookies, headers } from 'next/headers'
import { getRouteMetadata } from '@/lib/route-metadata'
import { getAccountDay } from '@orbit/shared/utils'
import { ACCOUNT_ID_HEADER } from '@/lib/auth-api'
import { TIME_ZONE_COOKIE } from '@/lib/client-cookie'
import { readRenderProfile } from '@/lib/server-profile'
import { readRenderTodayInitialHabits } from '../today-initial-data'
import { TodayPageClient } from '../today-page-client'

export function generateMetadata() {
  return getRouteMetadata('/')
}

interface TodayPageProps {
  searchParams: Promise<{ date?: string | string[] }>
}

export default async function TodayPage({ searchParams }: Readonly<TodayPageProps>) {
  const { date } = await searchParams
  const requestedDate = Array.isArray(date) ? date[0] : date
  // WHY: The saved time zone starts the habits read next to the profile read. The profile decides the day, so a wrong saved zone costs only one more read. https://nextjs.org/docs/app/getting-started/fetching-data#parallel-data-fetching
  const savedTimeZone = (await cookies()).get(TIME_ZONE_COOKIE)?.value
  const savedDay = savedTimeZone ? getAccountDay(new Date(), savedTimeZone) : null
  const savedDayHabits = savedDay ? readRenderTodayInitialHabits(requestedDate, savedDay) : null
  const initialProfile = await readRenderProfile().catch(() => null)
  const initialToday = getAccountDay(new Date(), initialProfile?.timeZone ?? null)
  const initialHabits = await (savedDay === initialToday ? savedDayHabits : readRenderTodayInitialHabits(requestedDate, initialToday))

  const seedAccountId = (await headers()).get(ACCOUNT_ID_HEADER)

  return <TodayPageClient initialToday={initialToday} initialHabits={initialHabits} initialProfile={initialProfile} seedAccountId={seedAccountId} />
}
