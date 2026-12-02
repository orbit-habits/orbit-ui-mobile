'use client'

import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { animate, m, useMotionValue, useReducedMotion } from 'motion/react'
import { motionEasings, motionDurations } from '@orbit/shared/theme'
import { getAllDoneOnDate } from '@orbit/shared/utils'
import { useTodayPage } from './use-today-page'
import {
  TodayHeaderRegion,
  TodayHabitsPanel,
  TodayOverlays,
} from './today-page-view'
import { SetupChecklistCard } from '@/components/today/setup-checklist-card'
import { TodayAstra } from '@/components/today/today-astra'
import type { TodayInitialHabits } from './today-initial-data'
import type { Profile } from '@orbit/shared/types/profile'
import { profileKeys } from '@orbit/shared/query'
import { PreloadedProfileContext, useProfile } from '@/hooks/use-profile'
import { useIsSeedOfHeldAccount, useRevalidateRouterSeed } from '@/hooks/use-router-seed'
import { useAccountGeneration } from '@/hooks/use-session-reset'
import { useUIStore } from '@/stores/ui-store'
import { ErrorState } from '@/components/ui/error-state'

import { Skeleton } from '@/components/ui/skeleton'
import { HabitListSkeleton } from '@/components/habits/habit-list/empty-state'

interface TodayPageClientProps {
  initialToday: string
  initialHabits: TodayInitialHabits | null
  initialProfile?: Profile | null
  seedAccountId?: string | null
}

function TodayDayTransition({
  date,
  children,
}: Readonly<{ date: string; children: React.ReactNode }>) {
  const prefersReducedMotion = useReducedMotion()
  const opacity = useMotionValue(1)
  const translateY = useMotionValue(0)
  const previousDateRef = useRef(date)

  useEffect(() => {
    const previousDate = previousDateRef.current
    if (prefersReducedMotion) {
      previousDateRef.current = date
      opacity.set(1)
      translateY.set(0)
      return
    }

    if (previousDate === date) return
    previousDateRef.current = date

    const isInFlight = Math.abs(translateY.get()) > 0.01 || opacity.get() < 0.999
    if (!isInFlight) {
      translateY.set(date > previousDate ? 8 : -8)
      opacity.set(0.9)
    }

    const transition = {
      duration: motionDurations.base / 1000,
      ease: motionEasings.enter,
    } as const
    const translateAnimation = animate(translateY, 0, transition)
    const opacityAnimation = animate(opacity, 1, transition)

    return () => {
      translateAnimation.stop()
      opacityAnimation.stop()
    }
  }, [date, opacity, prefersReducedMotion, translateY])

  return (
    <m.div
      data-today-day-transition=""
      className="flex min-w-0 flex-col gap-6"
      style={{ opacity, y: translateY }}
    >
      {children}
    </m.div>
  )
}

export function TodayPageClient({
  initialToday,
  initialHabits,
  initialProfile,
  seedAccountId = null,
}: Readonly<TodayPageClientProps>) {
  const t = useTranslations()
  const accountGeneration = useAccountGeneration()
  const todayResetVersion = useUIStore((state) => state.todayResetVersion)
  const [seedAccountGeneration] = useState(accountGeneration)
  const seedIsOfHeldAccount = useIsSeedOfHeldAccount(seedAccountId)
  const seedAllowed = seedIsOfHeldAccount && accountGeneration === seedAccountGeneration
  const preloadedProfile = seedAllowed ? initialProfile ?? undefined : undefined
  const accountHeldInitialHabits = seedAllowed ? initialHabits : null
  useRevalidateRouterSeed(profileKeys.detail(), preloadedProfile !== undefined)
  const { profile, isError, refetch } = useProfile({
    initialData: preloadedProfile,
  })
  const setTodayFabHidden = useUIStore((state) => state.setTodayFabHidden)
  useEffect(() => () => setTodayFabHidden(false), [setTodayFabHidden])
  useEffect(() => {
    if (!profile) setTodayFabHidden(isError)
  }, [isError, profile, setTodayFabHidden])
  if (!profile) {
    return isError
      ? <><h1 className="sr-only" tabIndex={-1}>{t('nav.today')}</h1><ErrorState fullSurface message={t('common.error')} action={<IconButton label={t('common.retry')} onClick={() => void refetch()}><RefreshCw size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} /></>
      : <div role="status" aria-busy="true" aria-label={t('profile.loading')} className="mx-auto flex w-full max-w-[740px] flex-col gap-6 py-4">
          <h1 className="sr-only" tabIndex={-1}>{t('nav.today')}</h1>
          <div className="px-4"><Skeleton variant="settings" grouped /></div>
          <HabitListSkeleton grouped />
        </div>
  }
  return <TodayPageContent key={todayResetVersion} initialToday={initialToday} initialHabits={accountHeldInitialHabits} preloadedProfile={preloadedProfile} />
}

function TodayPageContent({ initialToday, initialHabits, preloadedProfile }: Readonly<{
  initialToday: string
  initialHabits: TodayInitialHabits | null
  preloadedProfile?: Profile
}>) {
  const view = useTodayPage(initialToday, initialHabits)
  const completedDay = view.activeView === 'today' && !view.data.filters.frequencyUnit && view.nav.dateStr === view.nav.today &&
    getAllDoneOnDate(view.data.habitsById, view.data.childrenByParent, view.nav.dateStr).allDone

  return (
    <div className="relative mx-auto w-full max-w-[740px]">
      <TodayDayTransition date={view.nav.dateStr}>
        <PreloadedProfileContext.Provider value={preloadedProfile}>
          <TodayHeaderRegion view={view}>
            <TodayAstra
              today={view.nav.today}
              isTodaySelected={view.activeView === 'today' && view.nav.dateStr === view.nav.today}
              suppressed={completedDay || view.isSelectMode || view.showCreateModal || view.listSurfaceOpen || !view.data.hasFetched || view.data.showLoadError}
            />
          </TodayHeaderRegion>
          <SetupChecklistCard />
        </PreloadedProfileContext.Provider>

        <TodayHabitsPanel view={view} />
      </TodayDayTransition>

      <TodayOverlays view={view} />
    </div>
  )
}
