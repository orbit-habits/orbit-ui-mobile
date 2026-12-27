'use client'

import { useTranslations } from 'next-intl'
import type { ChecklistQuestion, ChecklistStepProps, FlowStepView } from '@orbit/shared/contracts/flow'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { addChecklistItem } from '@orbit/shared/utils'
import { HabitChecklist } from '@/components/habits/habit-checklist'
import { Answers } from '@/components/kit/answers'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useSaveTemplateView, useTemplateQuestionView } from './template-step'
import { ListChecks } from '@/components/ui/icons'

/** The checklist step "Tem passos dentro disso?". The template question and the save question are questions inside it, with their own `stepKey` and back. */
export function useChecklistStepView(props: Readonly<ChecklistStepProps>): FlowStepView {
  const { items, onItemsChange, onContinue } = props
  const t = useTranslations()
  const [question, setQuestion] = useAccountScopedState<ChecklistQuestion>('items')
  const [localPending, setLocalPending] = useAccountScopedState('')
  const pendingText = props.pendingItemText ?? localPending
  const changePending = (value: string) => {
    setLocalPending(value)
    props.onPendingItemChange?.(value)
  }
  const commitPending = (baseItems: readonly ChecklistItem[] = items) => {
    const next = addChecklistItem(baseItems, pendingText)
    if (next) onItemsChange(next)
    if (pendingText.length > 0) changePending('')
  }
  const leave = (then: () => void) => {
    commitPending()
    then()
  }
  const toItems = () => setQuestion('items')
  const templates = useTemplateQuestionView({
    onLoad: (loaded) => {
      const next = addChecklistItem(loaded, pendingText)
      onItemsChange(next ?? loaded)
      if (pendingText.length > 0) changePending('')
      toItems()
    },
    onWrite: toItems,
  })
  const save = useSaveTemplateView({ items, onSaved: toItems })
  if (question === 'templates') return { ...templates, stepKey: 'templates', onBack: toItems, leave }
  if (question === 'save') return { ...save, stepKey: 'save', onBack: toItems, leave }
  const hasItems = items.length > 0
  return {
    question: t('habits.flow.optional.checklist'),
    line: t('habits.flow.checklist.line'),
    options: <Answers label={t('habits.flow.optional.checklist')} value={null} onChange={(value, via) => {
      if (via === 'arrow') return
      if (value === 'none') {
        if (pendingText.length > 0) changePending('')
        onContinue()
      } else setQuestion('templates')
    }} options={[
      { value: 'none', label: t('habits.flow.optional.no'), hint: hasItems ? t('habits.flow.checklist.noWithItems') : undefined, disabled: hasItems },
      { value: 'template', label: t('habits.flow.checklist.useTemplate') },
    ]} />,
    free: (
      <HabitChecklist editable items={items} proposedItemCount={props.proposedItemCount} onItemsChange={onItemsChange}
        pendingItemText={pendingText} onPendingItemChange={changePending} />
    ),
    leave,
    primary: { next: true, label: t('habits.flow.continue'), onPress: () => leave(onContinue) },
    secondary: hasItems ? { label: t('habits.form.saveAsTemplate'), icon: ListChecks, onPress: () => setQuestion('save') } : undefined,
  }
}
