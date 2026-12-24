'use client'

import { useTranslations } from 'next-intl'
import type { Goal } from '@orbit/shared/types/goal'
import { getAccountDay, goalListDeadlineWords } from '@orbit/shared/utils'
import { useAccountTimeZone } from '@/hooks/use-account-time-zone'

/** What the list says about the deadline of a goal: the days left, today, or the days past. Nothing without a deadline. */
export function useDeadlineWords(goal: Goal): string {
  'use no memo' // WHY: React Compiler would cache this clock read, so a later render would keep the old time. https://react.dev/reference/react-compiler/directives/use-no-memo
  const t = useTranslations()
  const timeZone = useAccountTimeZone()
  return goalListDeadlineWords(goal, timeZone === undefined ? undefined : getAccountDay(new Date(), timeZone), (key, values) => t(key, values))
}
