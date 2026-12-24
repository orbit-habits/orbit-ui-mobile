'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ResultDialog } from '@/components/ui/result-dialog'

/**
 * The endings of the two flows of habit detail. An accepted reschedule closes with the result dialog, and `seeToday` goes to Hoje on the day of the habit.
 * A delete goes to Hoje at once, where the notice with its undo stands. `gone` keeps the load error away while the route leaves.
 */
export function useHabitDetailResult(goToToday: () => void) {
  const [movedTo, setMovedTo] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  return {
    movedTo,
    gone,
    deleted: () => { setGone(true); goToToday() },
    rescheduled: setMovedTo,
    seeToday: () => { setMovedTo(null); goToToday() },
    close: () => setMovedTo(null),
  }
}

/** The result dialog of an accepted reschedule, with the new date. */
export function HabitDetailResultDialog({ movedTo, onSeeToday, onClose }: Readonly<{ movedTo: string | null; onSeeToday: () => void; onClose: () => void }>) {
  const t = useTranslations()
  if (!movedTo) return null
  return <ResultDialog
    title={t('result.title')}
    sentence={t('result.habit.rescheduled', { date: movedTo })}
    primaryLabel={t('result.seeToday')}
    onPrimary={onSeeToday}
    onClose={onClose}
  />
}
