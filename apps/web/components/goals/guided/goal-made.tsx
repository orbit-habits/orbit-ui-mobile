'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatLocaleDate, GOAL_RESULT_DATE_FORMAT, goalResultSentenceKey } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { Paper } from '@/components/kit/paper'
import { PillButton } from '@/components/ui/pill-button'

interface GoalMadeProps {
  title: string
  deadline: string
  change: 'created' | 'updated'
  opensGoal: boolean
  onPrimary: () => void
  onCreateAnother?: () => void
}

/** The screen of a saved goal: full orange, the goal and its deadline in one sentence, and the ways on. */
export function GoalMade({ title, deadline, change, opensGoal, onPrimary, onCreateAnother }: Readonly<GoalMadeProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const line = t(goalResultSentenceKey(change, deadline), { title, date: deadline ? formatLocaleDate(deadline, locale, GOAL_RESULT_DATE_FORMAT) : '' })
  return (
    <Paper tone="moment" className="flex min-h-0 flex-1 flex-col">
      <MomentScreen paper="moment" max={46} scene={{ act: 'goalFlag', options: { target: 'sky' } }} title={t('result.title')} line={line} ways={<><PillButton onClick={onPrimary}>{t(opensGoal ? 'result.goal.open' : 'habits.flow.continue')}</PillButton>{onCreateAnother ? <PillButton variant="ghost" onClick={onCreateAnother}>{t('result.goal.another')}</PillButton> : null}</>} />
    </Paper>
  )
}
