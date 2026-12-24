import { useTranslation } from 'react-i18next'
import { formatLocaleDate, GOAL_RESULT_DATE_FORMAT, goalResultSentenceKey } from '@orbit/shared/utils'
import { Paper } from '@/components/kit/paper'
import { MomentScreen } from '@/components/kit/screens'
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
  const { t, i18n } = useTranslation()
  const line = t(goalResultSentenceKey(change, deadline), { title, date: deadline ? formatLocaleDate(deadline, i18n.language, GOAL_RESULT_DATE_FORMAT) : '' })
  return (
    <Paper tone="moment" style={{ flex: 1 }}>
      <MomentScreen paper="moment" max={46} scene={{ act: 'goalFlag', options: { target: 'sky' } }} title={t('result.title')} line={line} ways={<><PillButton onPress={onPrimary}>{t(opensGoal ? 'result.goal.open' : 'habits.flow.continue')}</PillButton>{onCreateAnother ? <PillButton variant="ghost" onPress={onCreateAnother}>{t('result.goal.another')}</PillButton> : null}</>} />
    </Paper>
  )
}
