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

/** The taps on the value of a goal. The page owns them, so a refused last step still has its word after "Target reached" closes. */
export function useGoalProgressTaps(goalId: string, goal: Goal | null, refetch: () => Promise<unknown>) {
  const update = useUpdateGoalProgress()
  return useGoalProgressStep(goal ?? { currentValue: 0, targetValue: 0 }, (request) => update.mutateAsync({ goalId, data: request, goalName: goal?.title, goalCount: goal?.targetValue, goalUnit: goal?.unit }), refetch)
}

/** The value of a goal between one tap down and one tap up. */
export function GoalProgressStep({ goal, taps }: Readonly<{ goal: Goal; taps: ReturnType<typeof useGoalProgressTaps> }>) {
  const t = useTranslations()
  const { value, failure, step } = taps
  return (
    <>
      <NumberStepper value={value} min={0} max={goal.targetValue} lessLabel={t('goals.detail.decrease')} moreLabel={t('goals.detail.increase')} onChange={(next) => void step(next)} />
      {failure ? <ErrorText>{getFriendlyErrorMessage(failure, t, 'goals.errors.progress', 'goalProgress')}</ErrorText> : null}
    </>
  )
}
