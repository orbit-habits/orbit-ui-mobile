'use client'

import { useState } from 'react'
import {
  createUseParentPromptSheet,
  deleteHabitConfirmMessage,
  parentPromptMessage,
  parentPromptRowLabel,
  type HabitListConfirmDialogsProps,
} from '@orbit/shared/hooks'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { PersonalText } from '@/components/ui/personal-text'

const useParentPromptSheet = createUseParentPromptSheet(useState)

function ParentPromptConfirmation(
  props: Readonly<Pick<HabitListConfirmDialogsProps, 't' | 'parentPrompt' | 'onSelectParentAncestor' | 'onConfirmParent' | 'onCancelParent'>>,
) {
  const { sheetPrompt, sheetKey, showAncestors, sheetProps } = useParentPromptSheet(props)
  return (
    <ConfirmSheet key={sheetKey} {...sheetProps}>
      {showAncestors && sheetPrompt ? (
        <div className="flex flex-col gap-2">
          {sheetPrompt.ancestors.map(({ habit, mode }, index) => (
            <div key={habit.id} className="flex min-w-0 items-start gap-2">
              <Checkbox
                disabled={!sheetProps.open}
                checked={index < sheetPrompt.selectedCount}
                onChange={(checked) => props.onSelectParentAncestor(index, checked)}
                label={parentPromptMessage(props.t, mode, habit.isBadHabit, habit.title)}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1 py-2">
                <PersonalText unclamped size="sm" tone="fg1">{habit.title}</PersonalText>
                <span className="text-sm text-[var(--fg-2)]">{parentPromptRowLabel(props.t, mode, habit.isBadHabit)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </ConfirmSheet>
  )
}

export function HabitListConfirmDialogs(props: Readonly<HabitListConfirmDialogsProps>) {
  const { t } = props
  return (
    <>
      <ConfirmSheet open={props.duplicateHabitName !== null} quickOptions title={t('habits.duplicateConfirmTitle')} message={t('habits.duplicateConfirmMessage', { name: props.duplicateHabitName ?? '' })} confirmLabel={t('habits.duplicateConfirm')} onCancel={props.onCancelDuplicate} onConfirm={props.onConfirmDuplicate} />
      <ParentPromptConfirmation t={t} parentPrompt={props.parentPrompt} onSelectParentAncestor={props.onSelectParentAncestor} onConfirmParent={props.onConfirmParent} onCancelParent={props.onCancelParent} />
      <ConfirmSheet
        open={props.showDeleteConfirm}
        title={t('habits.deleteConfirmTitle')}
        message={deleteHabitConfirmMessage(t, props.deleteHabitName, props.deleteDescendantCount)}
        confirmLabel={t('habits.deleteHabit')}
        destructive
        confirmImmediately
        loading={props.deletePending}
        onCancel={props.onCancelDelete}
        onCloseComplete={props.onDeleteClosed}
        onConfirm={props.onConfirmDelete}
      />
    </>
  )
}
