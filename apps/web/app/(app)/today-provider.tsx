'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { gamificationKeys } from '@orbit/shared/query'
import { getAccountDay, millisecondsUntilNextDay } from '@orbit/shared/utils'
import { useProfile } from '@/hooks/use-profile'
import { useAccountClockSeed } from '@/lib/account-clock'
import { useTodayTick } from './use-follow-today-sync'

// WHY: a consumer renders only when its own day string changes, in any time zone. https://react.dev/reference/react/useSyncExternalStore
function createDayClock(initialNow: number) {
  let now = initialNow
  const listeners = new Set<() => void>()
  return {
    initialNow,
    read: () => now,
    advance: (nextNow: number) => {
      now = nextNow
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

const TodayContext = createContext<{ clock: ReturnType<typeof createDayClock>; timeZone: string | null } | null>(null)

export function TodayProvider({ children }: Readonly<{ children: ReactNode }>) {
  'use memo'
  const queryClient = useQueryClient()
  const { profile } = useProfile()
  const seed = useAccountClockSeed()
  const timeZone = profile?.timeZone === undefined ? seed?.timeZone ?? null : profile.timeZone
  const [clock] = useState(() => createDayClock(seed?.now ?? Date.now()))
  const accountDayRef = useRef(getAccountDay(new Date(clock.initialNow), timeZone))

  const handleRollover = useCallback(() => {
    const nextNow = Date.now()
    const nextAccountDay = getAccountDay(new Date(nextNow), timeZone)
    clock.advance(nextNow)
    if (nextAccountDay !== accountDayRef.current) {
      accountDayRef.current = nextAccountDay
      void queryClient.invalidateQueries({ queryKey: gamificationKeys.all })
    }
  }, [clock, queryClient, timeZone])

  useTodayTick(handleRollover)

  useEffect(() => {
    const hydrationTimer = globalThis.setTimeout(handleRollover, 0)
    let rolloverTimer: ReturnType<typeof globalThis.setTimeout>
    const scheduleRollover = () => {
      rolloverTimer = globalThis.setTimeout(() => {
        handleRollover()
        scheduleRollover()
      }, millisecondsUntilNextDay(new Date(), timeZone))
    }
    scheduleRollover()
    return () => {
      globalThis.clearTimeout(hydrationTimer)
      globalThis.clearTimeout(rolloverTimer)
    }
  }, [handleRollover, timeZone])

  const value = useMemo(() => ({ clock, timeZone }), [clock, timeZone])

  return <TodayContext.Provider value={value}>{children}</TodayContext.Provider>
}

export function useToday(timeZone?: string | null): string {
  const today = useContext(TodayContext)
  if (today === null) {
    throw new Error('useToday must be used within a TodayProvider')
  }
  const { clock } = today
  const dayZone = timeZone === undefined ? today.timeZone : timeZone
  return useSyncExternalStore(
    clock.subscribe,
    () => getAccountDay(new Date(clock.read()), dayZone),
    () => getAccountDay(new Date(clock.initialNow), dayZone),
  )
}
