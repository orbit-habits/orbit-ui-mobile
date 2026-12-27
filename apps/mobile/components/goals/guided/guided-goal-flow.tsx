import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GuidedGoalFlowNavigation } from '@orbit/shared/hooks'
import { getGoalFlowStepError, type GoalDraftPort, type GoalFlowStep, type GoalFlowStepError, type GoalStepHint } from '@orbit/shared/utils'

export interface SavedGoal { goalId: string; title: string; deadline: string }

/** The hint state of the flow: a step validates its answer and shows the hint of the current form beside the field. */
export function useStepHints(draft: Pick<GoalDraftPort, 'description' | 'targetValue' | 'unit'>, flow: GuidedGoalNavigationLike, mode: 'create' | 'edit' = 'create') {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const [hint, setHint] = useState<GoalStepHint | null>(null)
  const show = (error: GoalFlowStepError) => setHint((current) => ({ field: error.field, message: t(error.key), request: (current?.request ?? 0) + 1 }))
  const submit = (step: GoalFlowStep) => {
    const error = getGoalFlowStepError(step, draft, locale, mode, mode === 'edit')
    if (error) { show(error); return }
    setHint(null)
    flow.advance()
  }
  return { hint, show, clear: () => setHint(null), submit }
}

type GuidedGoalNavigationLike = Pick<GuidedGoalFlowNavigation, 'advance'>
