'use client'

import { useTranslations } from 'next-intl'
import { skipWithQuestion, writeSkipGroup, type SkipWithQuestionInput } from '@orbit/shared/hooks'
import { useAppToast } from './use-app-toast'
import { useBulkSkipHabits } from './use-bulk-skip-habits'
import { useSkipHabit } from './use-habit-logging'

/** The skip of a habit from a place outside of Today. It asks first when the habit holds open sub-habits, and gives true when the skip is written. */
export function useSkipWithQuestion() {
  const t = useTranslations()
  const { showError } = useAppToast()
  const one = useSkipHabit()
  const group = useBulkSkipHabits()
  const skip = async (input: Pick<SkipWithQuestionInput, 'habit' | 'getChildren' | 'date' | 'today' | 'onAsk'>): Promise<boolean> => {
    const { date } = input
    let written = true
    const answered = await skipWithQuestion({
      ...input,
      skipOne: (habitId) => one.mutateAsync({ habitId, date }).catch(() => { written = false }),
      skipGroup: async (habitIds) => {
        const failed = await writeSkipGroup({ items: habitIds.map((habitId) => ({ habitId, date })), write: group.mutateAsync, showError, t })
        written = failed.length === 0
      },
    })
    return answered && written
  }
  return { skip, isPending: one.isPending || group.isPending }
}
