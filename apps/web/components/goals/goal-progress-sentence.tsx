'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { Goal } from '@orbit/shared/types/goal'
import { getFriendlyErrorMessage, goalAmountFromStepper, goalAmountText, goalNumber, readTypedNumber } from '@orbit/shared/utils'
import { NumberStepper } from '@/components/kit/number-stepper'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { FlowTop } from '@/components/kit/top-bar'
import { Caption, ErrorText } from '@/components/kit/words'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { FlowScreen } from '@/components/ui/flow-screen'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useGoalProgressEntry } from '@/hooks/use-goal-progress-entry'
import { useUpdateGoalProgress } from '@/hooks/use-goals'
import { DraftBackLine } from '@/components/ui/draft-back-line'
import { isSignedOutFailure } from '@/lib/client-action'
import { useEditDraft } from '@/lib/edit-draft'
import { useHeldAccountId } from '@/stores/auth-store'

/** Update the progress as one sentence: the number is the word in change, and the note is on the desk. */
export function GoalProgressSentence({ goal, refetch, onClose }: Readonly<{ goal: Goal; refetch: () => Promise<unknown>; onClose: () => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const update = useUpdateGoalProgress()
  const entry = useGoalProgressEntry(goal.currentValue, goal.targetValue, (request) => update.mutateAsync({ goalId: goal.id, data: request, goalName: goal.title, goalCount: goal.targetValue, goalUnit: goal.unit }), refetch, locale)
  const stored = { value: goalAmountText(goal.currentValue, locale), note: '' }
  const kept = useEditDraft({ accountId: useHeldAccountId(), flow: 'goal-progress', entityId: goal.id, stored, current: { value: entry.value, note: entry.note }, restore: (fields) => {
    if (fields.value !== undefined) entry.setValue(fields.value)
    if (fields.note !== undefined) entry.setNote(fields.note)
  } })
  const error = entry.failure && !isSignedOutFailure(entry.failure) ? getFriendlyErrorMessage(entry.failure, t, 'goals.errors.progress', 'goalProgress') : ''
  const discard = useDismissGuard({ isDirty: entry.isDirty, onDismiss: () => { kept.forget(); onClose() } })
  const requestClose = () => { if (!entry.busy) discard.requestDismiss() }
  const save = async () => { if (!entry.busy && await entry.submit()) { kept.forget(); onClose() } }
  const value = entry.value || '0'
  return (
    <FlowScreen label={t('goals.updateProgress')} onDismiss={requestClose}>
    <SentenceScreen
      top={<FlowTop position={1} total={1} progressLabel={t('habits.flow.progress', { position: 1, total: 1 })} backLabel={t('habits.flow.back')} closeLabel={t('habits.flow.close')} onBack={requestClose} onClose={requestClose} />}
      scene={{ act: 'guide', options: { target: 'sky', name: 'book', looks: [[0, 0.05]] } }}
      sentence={<Sentence>{t('goalSentence.done')} <SentenceWord active label={t('goals.form.progressQuestion')} onPress={() => undefined}>{value}</SentenceWord> {t('goalSentence.of', { target: goalNumber(goal.targetValue, locale), unit: goal.unit })}</Sentence>}
      desk={(
        <Desk ways={<PillButton loading={entry.busy} onClick={() => void save()}>{t('common.save')}</PillButton>}>
          {kept.restored ? <DraftBackLine onDiscard={() => { kept.discard(); entry.setValue(stored.value); entry.setNote('') }} /> : null}
          <NumberStepper value={readTypedNumber(entry.value, locale) ?? 0} min={0} unit={t('goalSentence.ofTarget', { target: goalNumber(goal.targetValue, locale) })} lessLabel={t('goals.form.targetLess')} moreLabel={t('goals.form.targetMore')} onChange={(next) => entry.setValue(goalAmountFromStepper(next, locale))} typing={{ text: entry.value, label: t('goals.form.progressQuestion'), onText: entry.setValue, onSubmit: () => void save(), enterKeyHint: 'done', error: entry.errorKey ? t(entry.errorKey) : undefined, focusRequest: entry.focusRequest }} />
          {entry.exceedsTarget ? <Caption>{t('goals.form.progressExceedsTarget')}</Caption> : null}
          <Input label={t('goals.progressNote')} hideLabel placeholder={t('goals.progressNote')} name="progressNote" enterKeyHint="done" value={entry.note} onChange={entry.setNote} onSubmit={() => void save()} autoComplete="off" disabled={entry.busy} error={entry.noteErrorKey ? t(entry.noteErrorKey) : undefined} focusRequest={entry.noteFocusRequest} />
          {error ? <ErrorText>{error}</ErrorText> : null}
        </Desk>
      )}
    />
    <DiscardChangesSheet open={discard.showDiscardDialog} onKeepEditing={discard.cancelDismiss} onDiscard={discard.confirmDismiss} />
    </FlowScreen>
  )
}
