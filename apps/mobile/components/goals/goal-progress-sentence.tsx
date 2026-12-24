import { useTranslation } from 'react-i18next'
import type { Goal } from '@orbit/shared/types/goal'
import { getFriendlyErrorMessage, goalAmountFromStepper } from '@orbit/shared/utils'
import { NumberStepper } from '@/components/kit/number-stepper'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { FlowTop } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { useGoalProgressEntry } from '@/hooks/use-goal-progress-entry'
import { useUpdateGoalProgress } from '@/hooks/use-goals'

/** Update the progress as one sentence: the number is the word in change, and the note is on the desk. */
export function GoalProgressSentence({ goal, refetch, onClose }: Readonly<{ goal: Goal; refetch: () => Promise<unknown>; onClose: () => void }>) {
  const { t } = useTranslation()
  const update = useUpdateGoalProgress()
  const entry = useGoalProgressEntry(goal.currentValue, goal.targetValue, (request) => update.mutateAsync({ goalId: goal.id, data: request, goalName: goal.title, goalCount: goal.targetValue, goalUnit: goal.unit }), refetch)
  const error = entry.failure ? getFriendlyErrorMessage(entry.failure, t, 'goals.errors.progress', 'goalProgress') : ''
  const save = async () => { if (!entry.busy && await entry.submit()) onClose() }
  return (
    <SentenceScreen
      top={<FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', { position: 1, total: 1 })} backLabel={t('habits.flow.back')} closeLabel={t('habits.flow.close')} onBack={onClose} onClose={onClose} />}
      scene={{ act: 'guide', options: { target: 'sky', name: 'book', looks: [[0, 0.05]] } }}
      sentence={<Sentence>{t('goalSentence.done')} <SentenceWord active label={t('goals.form.progressQuestion')} onPress={() => undefined}>{entry.value || '0'}</SentenceWord> {t('goalSentence.of', { target: goal.targetValue, unit: goal.unit })}</Sentence>}
      desk={(
        <Desk ways={<PillButton loading={entry.busy} onPress={() => void save()}>{t('common.save')}</PillButton>}>
          <NumberStepper value={Number(entry.value) || 0} min={0} unit={t('goalSentence.ofTarget', { target: goal.targetValue })} lessLabel={t('goals.form.targetLess')} moreLabel={t('goals.form.targetMore')} onChange={(next) => entry.setValue(goalAmountFromStepper(next))} typing={{ text: entry.value, label: t('goals.form.progressQuestion'), onText: entry.setValue, onSubmit: () => void save() }} />
          <Input label={t('goals.progressNote')} hideLabel placeholder={t('goals.progressNote')} name="progressNote" value={entry.note} onChange={entry.setNote} autoComplete="off" disabled={entry.busy} />
          {error ? <ErrorText>{error}</ErrorText> : null}
        </Desk>
      )}
    />
  )
}
