'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildHabitDetailReminderRows, buildHabitDetailUpdateRequest, formatLocaleDate, getHabitDisplayStartDate, parseAPIDate, type HabitFlowStepKey } from '@orbit/shared/utils'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useTimeFormat } from '@/hooks/use-time-format'
import { GoalPageOverlay } from '@/components/goals/goal-page-overlay'
import { ListRow } from '@/components/ui/list-row'
import { useUpdateHabit } from '@/hooks/use-update-habit'

function SlipAlertRow({ habit }: Readonly<{ habit: NormalizedHabit }>) {
  const t = useTranslations()
  const update = useUpdateHabit()
  const on = habit.slipAlertEnabled === true
  // eslint-disable-next-line local/max-button-words -- the drawing names this switch with these words
  return <ListRow title={t('habits.detail.slipAlert')} description={t('habits.detail.slipAlertDescription')} disabled={update.isPending} toggle={{ checked: on, onChange: (next) => { update.mutate({ habitId: habit.id, data: buildHabitDetailUpdateRequest(habit, { slipAlertEnabled: next }) }) } }} />
}

/** The plain rows under the facts: the reminders, the goals, the tags, the start, and the end when the habit has one. */
/** `schedule` is the words of the frequency and the time. The page gives it when the habit has sub-habits, because its header then shows the progress line in their place. */
export function HabitDetailFields({ habit, onEdit, schedule }: Readonly<{ habit: NormalizedHabit; onEdit: (step?: HabitFlowStepKey) => void; schedule?: string }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const [goalId, setGoalId] = useAccountScopedState<string | null>(null)
  const reminders = buildHabitDetailReminderRows(habit, t).map((row) => `${displayTime(row.time)} ${row.label}`).join(' · ')
  const goals = habit.linkedGoals ?? []
  const date = (value: Date) => formatLocaleDate(value, locale, { day: 'numeric', month: 'long' })
  return <div data-habit-detail-fields="" className="flex flex-col">
    {schedule ? <ListRow title={t('habits.detail.schedule')} value={schedule} onClick={() => onEdit('repeat')} /> : null}
    <ListRow title={t('habits.detail.reminders')} description={reminders || undefined} value={reminders ? undefined : t('habits.detail.noneReminders')} onClick={() => onEdit(habit.dueTime ? 'reminder' : 'reminderKind')} />
    {goals.length > 0
      ? goals.map((goal) => <ListRow key={goal.id} title={t('habits.detail.linkedGoals')} value={goal.title} onClick={() => setGoalId(goal.id)} />)
      : <ListRow title={t('habits.detail.linkedGoals')} value={t('habits.detail.noneGoals')} onClick={() => onEdit('optional:goals')} />}
    <ListRow title={t('habits.form.tags')} value={habit.tags.map((tag) => tag.name).join(', ') || t('habits.detail.noneTags')} onClick={() => onEdit('optional:tags')} />
    <ListRow title={t('habits.detail.startedOn')} value={date(parseAPIDate(getHabitDisplayStartDate(habit).slice(0, 10)))} readOnly />
    {habit.isBadHabit ? <SlipAlertRow habit={habit} /> : null}
    {/* eslint-disable-next-line local/max-button-words -- the label of the form for the end date */}
    {habit.endDate ? <ListRow title={t('habits.form.endDate')} value={date(parseAPIDate(habit.endDate))} readOnly /> : null}
    {goalId ? <GoalPageOverlay label={t('nav.progress')} goalId={goalId} onClose={() => setGoalId(null)} /> : null}
  </div>
}
