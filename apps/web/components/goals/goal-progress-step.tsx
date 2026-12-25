'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import { createUseGoalProgressStep } from '@orbit/shared/hooks'
import type { Goal } from '@orbit/shared/types/goal'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { NumberStepper } from '@/components/kit/number-stepper'
import { ErrorText } from '@/components/kit/words'
import { useUpdateGoalProgress } from '@/hooks/use-goals'
import { useAccountScopedState } from '@/hooks/use-session-reset'

const useGoalProgressStep = createUseGoalProgressStep({ useRef, useState: useAccountScopedState })

/** The value of a goal between one tap down and one tap up. */
export function GoalProgressStep({ goal, refetch }: Readonly<{ goal: Goal; refetch: () => Promise<unknown> }>) {
  const t = useTranslations()
  const update = useUpdateGoalProgress()
  const { value, failure, step } = useGoalProgressStep(goal, (request) => update.mutateAsync({ goalId: goal.id, data: request, goalName: goal.title, goalCount: goal.targetValue, goalUnit: goal.unit }), refetch)
  return (
    <>
      <NumberStepper value={value} min={0} max={goal.targetValue} lessLabel={t('goals.detail.decrease')} moreLabel={t('goals.detail.increase')} onChange={(next) => void step(next)} />
      {failure ? <ErrorText>{getFriendlyErrorMessage(failure, t, 'goals.errors.progress', 'goalProgress')}</ErrorText> : null}
    </>
  )
}
