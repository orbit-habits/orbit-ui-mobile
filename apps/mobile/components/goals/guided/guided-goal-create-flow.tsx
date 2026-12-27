import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createUseGoalCreateRun, type CreateGoalSheetProps } from '@orbit/shared/hooks'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { FlowScreen } from '@/components/ui/flow-screen'
import { useAppToast } from '@/hooks/use-app-toast'
import { useGoalCreation } from '@/hooks/use-goal-creation'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GoalSentence } from '../goal-sentence'
import { useGoalHabitNames } from './goal-habits-step'
import { GoalMade } from './goal-made'
import { useStepHints, type SavedGoal } from './guided-goal-flow'
import { useGuidedGoalFlow } from './use-guided-goal-flow'

const useGoalCreateRun = createUseGoalCreateRun({
  useRef,
  useGuidedGoalFlow,
  useGoalCreation,
  useStepHints,
  captureGuidedFlowCompleted,
})

function GoalCreateRun({ props, onSaved, dismissRef }: Readonly<{ props: CreateGoalSheetProps; onSaved: (goal: SavedGoal) => void; dismissRef: { current: (() => void) | null } }>) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const { showError } = useAppToast()
  const run = useGoalCreateRun({ props, onSaved, t, locale, showError })
  const names = useGoalHabitNames(run.form.habitIds, props.fromHabit)
  useEffect(() => { dismissRef.current = run.flow.canGoBack ? run.flow.back : run.requestClose })
  return (
    <>
      <GoalSentence
        mode="create" draft={run.draft} flow={run.flow} hint={run.hints.hint} submit={run.hints.submit} requestClose={run.requestClose}
        habits={{ ids: run.form.habitIds, names, onChange: run.form.setHabitIds, editable: !run.fromHabit }}
        save={{ label: t('goals.create'), onPress: run.create, loading: run.form.isSubmitting, error: run.saveError }}
      />
      <DiscardChangesSheet open={run.form.dismissGuard.showDiscardDialog} onKeepEditing={run.form.dismissGuard.cancelDismiss} onDiscard={run.form.dismissGuard.confirmDismiss} />
    </>
  )
}

/** The goal as a sentence with its desk, closed by the screen of the made goal. */
export function GuidedGoalCreateFlow(props: Readonly<CreateGoalSheetProps>) {
  const { t } = useTranslation()
  const [run, setRun] = useState(0)
  const [saved, setSaved] = useState<SavedGoal | null>(null)
  const dismissRef = useRef<(() => void) | null>(null)
  const { onOpenGoal } = props
  return (
    <FlowScreen label={saved?.title ?? t('goals.create')} onDismiss={() => (saved ? props.onClose() : dismissRef.current?.())}>
      {saved
        ? <GoalMade title={saved.title} deadline={saved.deadline} change="created" opensGoal={Boolean(onOpenGoal)} onPrimary={() => { props.onClose(); onOpenGoal?.(saved.goalId) }} onCreateAnother={() => { setSaved(null); setRun((current) => current + 1) }} />
        : <GoalCreateRun key={run} props={props} onSaved={setSaved} dismissRef={dismissRef} />}
    </FlowScreen>
  )
}
