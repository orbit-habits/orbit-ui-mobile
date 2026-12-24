'use client'

import { useEffect, useState } from 'react'
import {
  changedProgressFigures,
  readProgressFigures,
  type ProgressFigureKey,
  type ProgressFigureValues,
} from '@orbit/shared/utils'
import type { RetrospectiveMetrics } from '@orbit/shared/utils/retrospective'
import { useUIPreferencesReadiness, useUIStore } from '@/stores/ui-store'

const NOTHING_CHANGED: ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> = new Map()

/**
 * The root figures that changed since the person last saw them on this device, with the value that they had.
 * The comparison runs once per mount, as soon as the stored preferences are ready, so a figure that changes
 * while the person reads it never rolls. The values the person sees are kept only after that comparison.
 */
export function useChangedProgressFigures(metrics: Pick<RetrospectiveMetrics, 'completionRate' | 'activeDays' | 'weeklyConsistency'>): ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> {
  const ready = useUIPreferencesReadiness((state) => state.ready)
  const { completionRate, activeDays, bestWeekday } = readProgressFigures(metrics)
  const [changed, setChanged] = useState<ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> | null>(null)
  if (ready && changed === null) {
    const previous = useUIStore.getState().progressFiguresSeen
    const keys = changedProgressFigures(previous, { completionRate, activeDays, bestWeekday })
    setChanged(new Map([...keys].map((key) => [key, previous?.[key] ?? null])))
  }
  const compared = changed !== null
  useEffect(() => {
    if (compared) useUIStore.getState().setProgressFiguresSeen({ completionRate, activeDays, bestWeekday })
  }, [compared, completionRate, activeDays, bestWeekday])
  return changed ?? NOTHING_CHANGED
}
