import { STREAK_CROSSING_MILESTONES } from '../stores/engagement-prompt-store'
import type { Achievement, GamificationProfile } from '../types/gamification'
import { detectCrossedStreakMilestones, detectGamificationMilestones } from '../utils/gamification-selectors'
import type { StateHook } from './state-adapter'

export interface GamificationMilestonesAdapters {
  useState: StateHook
  useRef: <Value>(initial: Value) => { current: Value }
  useEffect: (effect: () => void, dependencies: readonly unknown[]) => void
  useCallback: (callback: () => void, dependencies: readonly unknown[]) => () => void
  /** The level the person already saw. On the web it goes away with the account. */
  useAcknowledgedLevel: (initial: number | null) => [number | null, (level: number | null) => void]
}

export interface GamificationMilestones {
  leveledUp: boolean
  newLevel: number | null
  newAchievements: Achievement[]
  crossedStreakMilestones: number[]
}

/** What the last read of the profile reached: a level, achievements and streak milestones. */
export function createUseGamificationMilestones({ useState, useRef, useEffect, useCallback, useAcknowledgedLevel }: GamificationMilestonesAdapters) {
  return function useGamificationMilestones(profile: GamificationProfile | null): GamificationMilestones & { clearLevelUp: () => void } {
    const previousLevelRef = useRef<number | null>(null)
    const previousStreakRef = useRef<number | null>(null)
    const previousAchievementIdsRef = useRef<Set<string>>(new Set())
    const [acknowledgedLevel, setAcknowledgedLevel] = useAcknowledgedLevel(null)
    const [milestones, setMilestones] = useState<GamificationMilestones>({ leveledUp: false, newLevel: null, newAchievements: [], crossedStreakMilestones: [] })

    useEffect(() => {
      const { leveledUp, newLevel, newAchievements, currentEarnedAchievementIds } = detectGamificationMilestones(
        profile,
        previousLevelRef.current,
        previousAchievementIdsRef.current,
        acknowledgedLevel,
      )
      const crossedStreakMilestones = detectCrossedStreakMilestones(
        previousStreakRef.current,
        profile?.currentStreak ?? null,
        STREAK_CROSSING_MILESTONES,
      )
      previousLevelRef.current = profile?.level ?? null
      previousStreakRef.current = profile?.currentStreak ?? null
      previousAchievementIdsRef.current = currentEarnedAchievementIds
      setMilestones({ leveledUp, newLevel, newAchievements, crossedStreakMilestones })
    }, [profile, acknowledgedLevel])

    const clearLevelUp = useCallback(() => {
      setAcknowledgedLevel(profile?.level ?? null)
    }, [profile?.level, setAcknowledgedLevel])

    return { ...milestones, clearLevelUp }
  }
}
