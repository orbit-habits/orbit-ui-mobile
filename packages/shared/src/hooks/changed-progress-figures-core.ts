import {
  changedProgressFigures,
  readProgressFigures,
  type ProgressFigureKey,
  type ProgressFigureValues,
} from '../utils/progress-figures'
import type { RetrospectiveMetrics } from '../utils/retrospective'
import type { StateHook } from './state-adapter'

const NOTHING_CHANGED: ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> = new Map()

interface ChangedProgressFiguresAdapters {
  useState: StateHook
  useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => void
  useReady: () => boolean
  getSeen: () => Partial<ProgressFigureValues> | null | undefined
  setSeen: (values: ProgressFigureValues) => void
}

/**
 * The root figures that changed since the person last saw them on this device, with the value that they had.
 */
export function createUseChangedProgressFigures({
  useState,
  useEffect,
  useReady,
  getSeen,
  setSeen,
}: ChangedProgressFiguresAdapters) {
  return function useChangedProgressFigures(
    metrics: Pick<RetrospectiveMetrics, 'completionRate' | 'activeDays' | 'weeklyConsistency'>,
  ): ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> {
    const ready = useReady()
    const { completionRate, activeDays, bestWeekday } = readProgressFigures(metrics)
    const [changed, setChanged] = useState<ReadonlyMap<ProgressFigureKey, ProgressFigureValues[ProgressFigureKey]> | null>(null)
    if (ready && changed === null) {
      const previous = getSeen()
      const normalizedPrevious: ProgressFigureValues | null = previous
        ? {
            completionRate: previous.completionRate ?? null,
            activeDays: previous.activeDays ?? null,
            bestWeekday: previous.bestWeekday ?? null,
          }
        : null
      const keys = changedProgressFigures(normalizedPrevious, { completionRate, activeDays, bestWeekday })
      setChanged(new Map([...keys].map((key) => [key, normalizedPrevious?.[key] ?? null])))
    }
    const compared = changed !== null
    useEffect(() => {
      if (compared) setSeen({ completionRate, activeDays, bestWeekday })
    }, [compared, completionRate, activeDays, bestWeekday])
    return changed ?? NOTHING_CHANGED
  }
}
