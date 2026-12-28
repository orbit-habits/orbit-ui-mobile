'use client'

import { skipFromOutside } from '@orbit/shared/hooks'
import type { SkipRequest } from '@orbit/shared/stores'
import { useSkipHabit } from './use-habit-logging'

/** The skip of a habit from a place outside of Today. It asks first when the habit holds open sub-habits, and gives true when the skip is written. */
export function useSkipWithQuestion() {
  const one = useSkipHabit()
  return { skip: (input: Omit<SkipRequest, 'done'>) => skipFromOutside(input, one.mutateAsync), isPending: one.isPending }
}
