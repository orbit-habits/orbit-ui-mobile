import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CreateGoalSheetProps } from '@orbit/shared/hooks'
import type { GoalType } from '@orbit/shared/types/goal'
import { buildGoalTitle, getGoalFlowStepError, goalFlowStepOfField, type GoalDraftPort } from '@orbit/shared/utils'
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

function GoalCreateRun({ props, onSaved, dismissRef }: Readonly<{ props: CreateGoalSheetProps; onSaved: (goal: SavedGoal) => void; dismissRef: { current: (() => void) | null } }>) {
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const submitted = useRef<Omit<SavedGoal, 'goalId'>>({ title: '', deadline: '' })
  const saved = useRef<SavedGoal | null>(null)
  const fromHabit = Boolean(props.fromHabit) || (props.initialHabitIds?.length ?? 0) > 0
  const flow = useGuidedGoalFlow({ mode: 'create', fromHabit })
  const form = useGoalCreation({
    open: true, initialHabitIds: props.initialHabitIds, translate: t, showError,
    closeSheet: (finish) => finish(),
    onCreated: (goalId, habitIds) => {
      saved.current = { goalId, ...submitted.current }
      captureGuidedFlowCompleted('goal_create', flow.steps.length, false)
      props.onCreated?.(goalId, habitIds)
    },
    onClose: () => { if (saved.current) onSaved(saved.current); else props.onClose() },
  })
  const hints = useStepHints(form, flow)
  const draft: GoalDraftPort = {
    goalType: form.goalType, description: form.description, targetValue: form.targetValue, unit: form.unit, deadline: form.deadline,
    setDescription: (value) => { hints.clear(); form.setDescription(value) },
    setTargetValue: (value) => { hints.clear(); form.setTargetValue(value) },
    setUnit: (value) => { hints.clear(); form.setUnit(value) },
    setDeadline: form.setDeadline,
    chooseType: (type: GoalType) => { if (type !== form.goalType) form.handleTypeChange(type) },
  }
  const create = () => {
    const error = getGoalFlowStepError('what', form) ?? getGoalFlowStepError('amount', form, 'create', true)
    if (error) { hints.show(error); flow.open(goalFlowStepOfField(error.field)); return }
    submitted.current = { title: buildGoalTitle(form.description, form.targetValue, form.unit), deadline: form.deadline }
    void form.onSubmit()
  }
  const names = useGoalHabitNames(form.habitIds, props.fromHabit)
  const requestClose = () => { if (!form.isSubmitting) form.dismissGuard.requestDismiss() }
  useEffect(() => { dismissRef.current = flow.canGoBack ? flow.back : requestClose })
  return (
    <>
      <GoalSentence
        mode="create" draft={draft} flow={flow} hint={hints.hint} submit={hints.submit} requestClose={requestClose}
        habits={{ ids: form.habitIds, names, onChange: form.setHabitIds, editable: !fromHabit }}
        save={{ label: t('goals.create'), onPress: create, loading: form.isSubmitting, error: form.formError || Object.values(form.fieldErrors)[0] }}
      />
      <DiscardChangesSheet open={form.dismissGuard.showDiscardDialog} onKeepEditing={form.dismissGuard.cancelDismiss} onDiscard={form.dismissGuard.confirmDismiss} />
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
