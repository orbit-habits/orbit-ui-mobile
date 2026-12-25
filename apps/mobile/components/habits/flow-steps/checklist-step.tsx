
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { Answers } from '@/components/kit/answers'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useSaveTemplateView, useTemplateQuestionView } from './template-step'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { ListChecks } from '@/components/ui/icons'

export interface ChecklistStepProps {
  items: ChecklistItem[]
  onItemsChange: (items: ChecklistItem[]) => void
  proposedItemCount?: number
  pendingItemText?: string
  onPendingItemChange?: (text: string) => void
  /** Leaves the step: the host returns to the summary or the list of optional questions. */
  onContinue: () => void
}

type ChecklistQuestion = 'items' | 'templates' | 'save'

function usePendingItemGuard(pending: string, onDiscard: () => void) {
  const next = useRef<() => void>(() => {})
  const guard = useDismissGuard({ isDirty: pending.trim().length > 0, onDismiss: () => { onDiscard(); next.current() } })
  return {
    leave: (then: () => void) => { next.current = then; guard.requestDismiss() },
    sheet: <DiscardChangesSheet open={guard.showDiscardDialog} onKeepEditing={guard.cancelDismiss} onDiscard={guard.confirmDismiss} />,
  }
}

/** The checklist step "Tem passos dentro disso?". The template question and the save question are questions inside it, with their own `stepKey` and back. */
export function useChecklistStepView(props: Readonly<ChecklistStepProps>): FlowStepView {
  const { items, onItemsChange, onContinue } = props
  const { t } = useTranslation()
  const [question, setQuestion] = useAccountScopedState<ChecklistQuestion>('items')
  const toItems = () => setQuestion('items')
  const templates = useTemplateQuestionView({ showing: question === 'templates', onLoad: (loaded) => { onItemsChange(loaded); toItems() }, onWrite: toItems })
  const save = useSaveTemplateView({ items, onSaved: toItems })
  const pending = usePendingItemGuard(props.pendingItemText ?? '', () => props.onPendingItemChange?.(''))
  if (question === 'templates') return { ...templates, stepKey: 'templates', onBack: toItems, leave: pending.leave, free: <>{templates.free}{pending.sheet}</> }
  if (question === 'save') return { ...save, stepKey: 'save', onBack: toItems, leave: pending.leave, free: <>{save.free}{pending.sheet}</> }
  const hasItems = items.length > 0
  return {
    question: t('habits.flow.optional.checklist'),
    line: t('habits.flow.checklist.line'),
    options: <Answers label={t('habits.flow.optional.checklist')} value={null} onChange={(value) => { if (value === 'none') pending.leave(onContinue); else setQuestion('templates') }} options={[
      { value: 'none', label: t('habits.flow.optional.no'), hint: hasItems ? t('habits.flow.checklist.noWithItems') : undefined, disabled: hasItems },
      { value: 'template', label: t('habits.flow.checklist.useTemplate') },
    ]} />,
    free: (
      <>
        <HabitChecklist editable items={items} proposedItemCount={props.proposedItemCount} onItemsChange={onItemsChange}
          pendingItemText={props.pendingItemText} onPendingItemChange={props.onPendingItemChange} />
        {pending.sheet}
      </>
    ),
    leave: pending.leave,
    primary: { label: t('habits.flow.continue'), onPress: () => pending.leave(onContinue) },
    secondary: hasItems ? { label: t('habits.form.saveAsTemplate'), icon: ListChecks, onPress: () => setQuestion('save') } : undefined,
  }
}
