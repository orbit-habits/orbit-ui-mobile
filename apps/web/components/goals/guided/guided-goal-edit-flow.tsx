'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { buildGoalUpdateRequest, createGoalEditDraft, getGoalEditError, isGoalEditDirty, type GoalEditSource } from '@orbit/shared/hooks'
import { createGoalEditPort, getFriendlyErrorMessage, goalFlowStepOfField } from '@orbit/shared/utils'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { DraftBackLine } from '@/components/ui/draft-back-line'
import { isSignedOutFailure } from '@/lib/client-action'
import { useEditDraft } from '@/lib/edit-draft'
import { useHeldAccountId } from '@/stores/auth-store'
import { FlowScreen } from '@/components/ui/flow-screen'
import { useBackendFieldErrors } from '@/hooks/use-backend-field-errors'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useUpdateGoal } from '@/hooks/use-goals'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import { GoalSentence } from '../goal-sentence'
import { GoalMade } from './goal-made'
import { useStepHints, type SavedGoal } from './guided-goal-flow'
import { useGuidedGoalFlow } from './use-guided-goal-flow'

interface GuidedGoalEditFlowProps {
  goal: GoalEditSource & { id: string }
  onClose: () => void
}

function GoalEditRun({ goal, onClose, onSaved }: Readonly<GuidedGoalEditFlowProps & { onSaved: (goal: SavedGoal) => void }>) {
  const t = useTranslations()
  const locale = useLocale()
  const translate = (key: string, values?: Record<string, string | number | Date>) => t(key, values)
  const updateGoal = useUpdateGoal()
  const submission = useSubmitHold()
  const flow = useGuidedGoalFlow({ mode: 'edit', fromHabit: false })
  const [formError, setFormError] = useState('')
  const [draft, setDraft] = useState(() => createGoalEditDraft(goal, locale))
  const stored = createGoalEditDraft(goal, locale)
  const kept = useEditDraft({ accountId: useHeldAccountId(), flow: 'goal-edit', entityId: goal.id, stored, current: draft, restore: (fields) => setDraft((current) => ({ ...current, ...fields })) })
  const hints = useStepHints(draft, flow, 'edit')
  const backendErrors = useBackendFieldErrors({ description: draft.description, targetValue: draft.targetValue, unit: draft.unit }, { description: 'Title', targetValue: 'TargetValue', unit: 'Unit' })
  const port = createGoalEditPort(goal, draft, (change) => { hints.clear(); setDraft((current) => ({ ...current, ...change })) })
  const discard = useDismissGuard({ isDirty: isGoalEditDirty(draft, goal, locale), onDismiss: () => { kept.forget(); onClose() } })
  const save = () => submission.run(async (startRequest) => {
    const error = getGoalEditError(draft, locale)
    const request = buildGoalUpdateRequest(draft, locale)
    if (error || !request) { if (error) { hints.show(error); flow.open(goalFlowStepOfField(error.field)) } return 'stay' }
    setFormError('')
    startRequest()
    try {
      await updateGoal.mutateAsync({ goalId: goal.id, data: request })
      kept.forget()
      captureGuidedFlowCompleted('goal_edit', flow.steps.length, false)
      onSaved({ goalId: goal.id, title: request.title, deadline: draft.deadline })
      return 'leave'
    } catch (failure: unknown) {
      if (isSignedOutFailure(failure)) return 'stay'
      if (!backendErrors.reportBackendErrors(failure).handled) setFormError(getFriendlyErrorMessage(failure, translate, 'goals.errors.update', 'goal'))
      return 'stay'
    }
  })
  const requestClose = () => { if (!submission.isRunning()) discard.requestDismiss() }
  return (
    <FlowScreen label={t('goals.detail.edit')} onDismiss={flow.canGoBack ? flow.back : requestClose}>
      <GoalSentence mode="edit" draft={port} flow={flow} hint={hints.hint} submit={hints.submit} requestClose={requestClose} notice={kept.restored ? <DraftBackLine onDiscard={() => { kept.discard(); setDraft(stored) }} /> : null} save={{ label: t('common.save'), onPress: () => void save(), loading: submission.waiting, error: formError || Object.values(backendErrors.fieldErrors)[0] }} />
      <DiscardChangesSheet open={discard.showDiscardDialog} onKeepEditing={discard.cancelDismiss} onDiscard={discard.confirmDismiss} />
    </FlowScreen>
  )
}

/** The goal edit: the same sentence as the creation, with each word open to change. A save closes with the screen of the saved goal. */
export function GuidedGoalEditFlow({ goal, onClose }: Readonly<GuidedGoalEditFlowProps>) {
  const [saved, setSaved] = useState<SavedGoal | null>(null)
  if (!saved) return <GoalEditRun goal={goal} onClose={onClose} onSaved={setSaved} />
  return <FlowScreen label={saved.title} onDismiss={onClose}><GoalMade title={saved.title} deadline={saved.deadline} change="updated" opensGoal onPrimary={onClose} /></FlowScreen>
}
