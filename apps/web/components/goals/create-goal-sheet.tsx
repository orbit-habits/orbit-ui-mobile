'use client'

import type { CreateGoalSheetProps } from '@orbit/shared/hooks'
import { GuidedGoalCreateFlow } from './guided/guided-goal-create-flow'

type CreateGoalSheetHostProps = CreateGoalSheetProps & { restoreFocusOnCreate?: boolean }

/** An open sheet is the goal as a sentence. Closed, it shows nothing. */
export function CreateGoalSheet(props: Readonly<CreateGoalSheetHostProps>) {
  return props.open ? <GuidedGoalCreateFlow {...props} /> : null
}
