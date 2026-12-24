'use client'

import type { ProgressSubmenuId } from '@orbit/shared/utils/progress-navigation'
import { ProgressGoalsContent } from './goals/progress-goals-content'
import { ProgressGamificationRoute } from './progress-gamification-content'
import { ProgressOverviewRoute } from './progress-overview'

export function ProgressContent({ screen = 'overview', goalId }: Readonly<{ screen?: ProgressSubmenuId | 'overview'; goalId?: string }>) {
  if (screen === 'overview') return <ProgressOverviewRoute />
  if (screen === 'goals') return <ProgressGoalsContent goalId={goalId} />
  return <ProgressGamificationRoute screen={screen} />
}
