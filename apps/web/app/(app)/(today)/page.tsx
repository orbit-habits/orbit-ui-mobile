import { headers } from 'next/headers'
import { getRouteMetadata } from '@/lib/route-metadata'
import { getAccountDay } from '@orbit/shared/utils'
import { ACCOUNT_ID_HEADER } from '@/lib/auth-api'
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
  const initialProfile = await readRenderProfile().catch(() => null)
  const initialToday = getAccountDay(new Date(), initialProfile?.timeZone ?? null)
  const initialHabits = await readRenderTodayInitialHabits(requestedDate, initialToday, initialProfile?.showGeneralOnToday ?? false)

  const seedAccountId = (await headers()).get(ACCOUNT_ID_HEADER)

  return <TodayPageClient initialToday={initialToday} initialHabits={initialHabits} initialProfile={initialProfile} seedAccountId={seedAccountId} />
}
