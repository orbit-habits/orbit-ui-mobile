'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getOrbitRest } from '@orbit/shared/chat'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { Profile } from '@orbit/shared/types/profile'
import { getReturnBacklog, type ReturningInterval } from '@orbit/shared/utils'
import { TodayReturn } from '@/components/today/today-return'
import { TodayReturnOffer } from '@/components/today/today-return-offer'
import { useOffline } from '@/hooks/use-offline'
import { useOpenHabit } from '@/hooks/use-open-habit'
import { useUIStore } from '@/stores/ui-store'

/** The page of the day after days away. A person on Pro with a lot left behind gets the offer of a plan. */
export function TodayReturning({ nav, habits, returning, profile, roots, top }: Readonly<{ nav: Readonly<{ today: string; dateStr: string }>; habits: ReadonlyMap<string, NormalizedHabit>; returning: ReturningInterval; profile: Profile | undefined; roots: readonly NormalizedHabit[]; top: ReactNode }>) {
  const t = useTranslations()
  const router = useRouter()
  const openHabit = useOpenHabit()
  const { isOnline } = useOffline()
  const answer = () => useUIStore.getState().setReturnAnsweredOn(nav.today)
  const backlog = getReturnBacklog(habits.values(), { hasProAccess: Boolean(profile?.hasProAccess), resting: Boolean(getOrbitRest({ isOnline, profile })) })
  if (backlog) return <TodayReturnOffer top={top} backlog={backlog} onAnswer={answer} />
  const line = returning.kind === 'elapsed' ? t('todayAi.returningElapsed', { days: returning.days }) : t('todayAi.returningBounded')
  return <TodayReturn top={top} line={line} habits={roots} onOpen={(id) => openHabit(id, nav.dateStr, true)} onProgress={() => router.push('/progress')} onDay={answer} />
}
