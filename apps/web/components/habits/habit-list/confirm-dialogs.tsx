'use client'

import { useState } from 'react'
import type { ParentPromptChain } from '@orbit/shared/utils'
import { Checkbox } from '@/components/ui/checkbox'
import { PersonalText } from '@/components/ui/personal-text'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { plural } from '@/lib/plural'
import { useFlag } from '@/hooks/use-flag'

interface HabitListConfirmDialogsProps {
  t: (key: string, params?: Record<string, string | number | Date>) => string
  showDeleteConfirm: boolean
  deletePending: boolean
  deleteHabitName: string
  deleteDescendantCount: number
  duplicateHabitName: string | null
  parentPrompt: ParentPromptChain | null
  onSelectParentAncestor: (index: number, checked: boolean) => void
  onConfirmDelete: () => void
  onCancelDelete: () => void
  onDeleteClosed: () => void
  onConfirmDuplicate: () => void
  onCancelDuplicate: () => void
  onConfirmParent: () => void
  onCancelParent: () => void
}

function parentPromptMessage(t: HabitListConfirmDialogsProps['t'], mode: ParentPromptChain['mode'], isBadHabit: boolean, name: string) {
  if (mode === 'skip') return t('habits.autoSkipParentMessage', { name })
  if (isBadHabit) return t('habits.autoSlipParentMessage', { name })
  return t('habits.autoLogParentMessage', { name })
}

function parentPromptRowLabel(t: HabitListConfirmDialogsProps['t'], mode: ParentPromptChain['mode'], isBadHabit: boolean) {
  if (mode === 'skip') return t('habits.bulkSkipConfirm')
  if (isBadHabit) return t('habits.autoSlipParentRow')
  return t('habits.bulkLogConfirm')
}

function parentPromptCopy(t: HabitListConfirmDialogsProps['t'], prompt: ParentPromptChain | null, question: boolean) {
  const mode = prompt?.mode ?? 'log'
  const skip = mode === 'skip'
  const slip = !skip && prompt?.habit.isBadHabit === true
  const severalAncestors = prompt !== null && prompt.ancestors.length > 1
  const ask = parentPromptMessage(t, mode, prompt?.habit.isBadHabit === true, prompt?.habit.title ?? '')
  const answer = skip ? t('habits.autoSkipParentConfirm') : slip ? t('habits.autoSlipParentConfirm') : t('habits.autoLogParentConfirm')
  const applyChanges = t('chat.pendingOp.action.applyChanges')
  const title = skip ? t('habits.autoSkipParentTitle') : slip ? t('habits.autoSlipParentTitle') : t('habits.autoLogParentTitle')
  if (severalAncestors) return { question, severalAncestors, title, message: '', confirmLabel: applyChanges }
  if (question) return { question, severalAncestors, title: ask, message: '', confirmLabel: answer }
  return { question, severalAncestors, title, message: ask, confirmLabel: answer }
}

function ParentPromptConfirmation({ t, parentPrompt, onSelectParentAncestor, onConfirmParent, onCancelParent }: Readonly<Pick<HabitListConfirmDialogsProps, 't' | 'parentPrompt' | 'onSelectParentAncestor' | 'onConfirmParent' | 'onCancelParent'>>) {
  const [parentSheet, setParentSheet] = useState({ prompt: parentPrompt, closed: false })
  if (parentSheet.prompt?.habit.id !== parentPrompt?.habit.id && (!parentSheet.prompt || parentSheet.closed)) {
    setParentSheet({ prompt: parentPrompt, closed: false })
  }
  const sheetPrompt = parentSheet.prompt?.habit.id === parentPrompt?.habit.id ? parentPrompt : parentSheet.prompt
  const open = parentPrompt !== null && parentSheet.prompt?.habit.id === parentPrompt.habit.id
  const closed = () => setParentSheet((current) => ({ ...current, closed: true }))
  const copy = parentPromptCopy(t, sheetPrompt, useFlag('orbit_guided_flows'))
  return (
    <ConfirmSheet
      key={sheetPrompt?.habit.id ?? 'parent-prompt'}
      open={open}
      quickOptions={copy.question}
      title={copy.title}
      message={copy.message}
      confirmLabel={copy.confirmLabel}
      confirmDisabled={sheetPrompt?.selectedCount === 0}
      cancelLabel={t('common.notNow')}
      onCancel={() => { closed(); onCancelParent() }}
      onCloseComplete={closed}
      onConfirm={() => { closed(); onConfirmParent() }}
    >
      {sheetPrompt && copy.severalAncestors ? (
        <div className="flex flex-col gap-2">
          {sheetPrompt.ancestors.map(({ habit, mode }, index) => (
            <div key={habit.id} className="flex min-w-0 items-start gap-2">
              <Checkbox disabled={!open} checked={index < sheetPrompt.selectedCount} onChange={(checked) => onSelectParentAncestor(index, checked)} label={parentPromptMessage(t, mode, habit.isBadHabit, habit.title)} />
              <div className="flex min-w-0 flex-1 flex-col gap-1 py-2">
                <PersonalText unclamped className="text-sm text-[var(--fg-1)]">{habit.title}</PersonalText>
                <span className="text-sm text-[var(--fg-2)]">{parentPromptRowLabel(t, mode, habit.isBadHabit)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </ConfirmSheet>
  )
}

export function HabitListConfirmDialogs({
  t,
  showDeleteConfirm,
  deletePending,
  deleteHabitName,
  deleteDescendantCount,
  duplicateHabitName,
  parentPrompt,
  onConfirmDelete,
  onCancelDelete,
  onDeleteClosed,
  onConfirmDuplicate,
  onCancelDuplicate,
  onConfirmParent,
  onSelectParentAncestor,
  onCancelParent,
}: Readonly<HabitListConfirmDialogsProps>) {
  const guided = useFlag('orbit_guided_flows')
  return (
    <>
      <ConfirmSheet
        open={duplicateHabitName !== null}
        quickOptions={guided}
        title={t('habits.duplicateConfirmTitle')}
        message={t('habits.duplicateConfirmMessage', { name: duplicateHabitName ?? '' })}
        confirmLabel={t('habits.duplicateConfirm')}
        onCancel={onCancelDuplicate}
        onConfirm={onConfirmDuplicate}
      />
      <ParentPromptConfirmation t={t} parentPrompt={parentPrompt} onSelectParentAncestor={onSelectParentAncestor} onConfirmParent={onConfirmParent} onCancelParent={onCancelParent} />
      <ConfirmSheet
        open={showDeleteConfirm}
        title={t('habits.deleteConfirmTitle')}
        message={plural(
          t('habits.deleteListConfirmMessage', {
            name: deleteHabitName,
            count: deleteDescendantCount,
          }),
          deleteDescendantCount,
        )}
        confirmLabel={t('habits.deleteHabit')}
        destructive
        confirmImmediately
        loading={deletePending}
        onCancel={onCancelDelete}
        onCloseComplete={onDeleteClosed}
        onConfirm={onConfirmDelete}
      />
    </>
  )
}
