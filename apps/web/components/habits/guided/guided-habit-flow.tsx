'use client'

import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { MomentScreen } from '@/components/kit/screens'
import { FlowTop } from '@/components/kit/top-bar'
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

const SAVING_WAY_OUT_MS = 5000

// WHY: "Saving" always ends. After 5 seconds it has the close control of the flow, which shows the summary again while the request goes on, https://github.com/orbit-habits/orbit-tickets/issues/3167
function useSavingWayOut(saving: boolean) {
  const [wait, setWait] = useState({ saving, offered: false, left: false })
  if (wait.saving !== saving) setWait({ saving, offered: false, left: false })
  useEffect(() => {
    if (!saving) return
    const timer = setTimeout(() => setWait((current) => ({ ...current, offered: true })), SAVING_WAY_OUT_MS)
    return () => clearTimeout(timer)
  }, [saving])
  return { offered: wait.saving === saving && wait.offered, left: wait.saving === saving && wait.left, leave: () => setWait((current) => ({ ...current, left: true })) }
}

/** The guided create and edit flow. It renders one question at a time over the form state the modal owns. */
export function GuidedHabitFlow(props: Readonly<GuidedHabitFlowProps>) {
  const { formHelpers, fields, mode = 'create' } = props
  const t = useTranslations()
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
  const saving = Boolean(props.pending) && mode === 'create' && step === 'summary'
  const wayOut = useSavingWayOut(saving)
  if (saving && !wayOut.left) {
    const top = wayOut.offered ? <FlowTop position={flow.position.position} total={flow.position.total} progressLabel={t('habits.flow.progress', { position: flow.position.position, total: flow.position.total })} backLabel={t('habits.flow.back')} onClose={wayOut.leave} closeLabel={t('habits.flow.close')} /> : undefined
    return <MomentScreen top={top} scene={{ act: 'busy', options: { target: 'sky', fy: 0.66, size: 1.6 } }} title={t('habits.flow.saved')} />
  }
  return (
    <HabitSentenceFrame flow={{ ...flow, open: (target) => leave(() => flow.open(target)) }} formHelpers={formHelpers} fields={fields} view={view} step={step} asTitle={mode === 'create' && step === 'what'} lockedGeneral={props.lockedGeneral} moreView={mode === 'edit' ? views.more : undefined}
      onBack={view.onBack ?? hostBack} onClose={props.onClose} />
  )
}
