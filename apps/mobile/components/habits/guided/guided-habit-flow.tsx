import { useEffect } from 'react'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { useTranslation } from 'react-i18next'
import { MomentScreen } from '@/components/kit/screens'
import { HabitSentenceFrame } from './habit-sentence-frame'
import { useHabitFlowTracking } from './use-flow-tracking'
import { useDetailViews } from './guided-detail-views'
import {
  usePhraseView,
  useReminderView,
  useSummaryView,
  useTimeView,
  useTypeView,
  useWhenView,
  type GuidedHabitFlowProps,
} from './guided-step-views'
import { useGuidedHabitFlow } from './use-guided-habit-flow'

export type { GuidedHabitCompletion } from '@orbit/shared/utils'
export type { GuidedHabitFields, GuidedHabitFlowProps } from './guided-step-views'

function useStepBack(target: GuidedHabitFlowProps['stepBack'], back: (() => void) | undefined) {
  useEffect(() => {
    if (!target) return undefined
    target.current = back ?? null
    return () => { target.current = null }
  }, [back, target])
}

/** The guided create and edit flow. It renders one question at a time over the form state the modal owns. */
export function GuidedHabitFlow(props: Readonly<GuidedHabitFlowProps>) {
  const { formHelpers, fields, mode = 'create' } = props
  const { t } = useTranslation()
  const flow = useGuidedHabitFlow({ formHelpers, lockedGeneral: props.lockedGeneral, mode, startStep: props.startStep, initialDraftState: props.initialDraftState, onFlowStateChange: props.onFlowStateChange, onReminderEnabledChange: fields.onReminderEnabledChange, onSlipAlertEnabledChange: fields.onSlipAlertEnabledChange, onPhraseOwnershipChange: fields.onPhraseOwnershipChange, suggestSetup: fields.onSuggestSetup })
  const input = { flow, formHelpers }
  const views: Partial<Record<string, FlowStepView>> = {
    what: usePhraseView(input),
    when: useWhenView(input),
    time: useTimeView(input),
    reminder: useReminderView({ ...input, fields }),
    type: useTypeView({ ...input, lockedGeneral: props.lockedGeneral }),
    summary: useSummaryView({ ...input, props }),
    ...useDetailViews({ ...input, fields }),
  }
  if (views.more) views.more = { ...views.more, free: views.summary!.free, primary: views.summary!.primary }
  const step = flow.current.step
  const view = views[step] ?? views.summary!
  useHabitFlowTracking(mode === 'create' ? 'habit_create' : 'habit_edit', view.stepKey ?? step, flow.position.total)
  const firstStep = mode === 'create' ? 'what' : 'summary'
  const leave = view.leave ?? ((then: () => void) => then())
  const hostBack = step === firstStep ? undefined : () => leave(() => { flow.back() })
  useStepBack(props.stepBack, view.onBack ?? hostBack)
  if (props.pending && mode === 'create' && step === 'summary') return <MomentScreen scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} title={t('habits.flow.saved')} />
  return (
    <HabitSentenceFrame flow={{ ...flow, open: (target) => leave(() => flow.open(target)) }} formHelpers={formHelpers} fields={fields} view={view} step={step} asTitle={mode === 'create' && step === 'what'} lockedGeneral={props.lockedGeneral}
      onBack={view.onBack ?? hostBack} onClose={props.onClose} />
  )
}
