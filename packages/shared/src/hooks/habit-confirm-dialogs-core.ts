import { HABIT_SHEET_SCENES } from '../utils/habit-moments'
import type { ParentPromptChain } from '../utils/parent-prompt-chain'
import { plural } from '../utils/plural'
import type { StateHook } from './state-adapter'

export interface HabitListConfirmDialogsProps {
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

export function parentPromptMessage(
  t: HabitListConfirmDialogsProps['t'],
  mode: ParentPromptChain['mode'],
  isBadHabit: boolean,
  name: string,
): string {
  if (mode === 'skip') return t('habits.autoSkipParentMessage', { name })
  if (isBadHabit) return t('habits.autoSlipParentMessage', { name })
  return t('habits.autoLogParentMessage', { name })
}

export function parentPromptRowLabel(
  t: HabitListConfirmDialogsProps['t'],
  mode: ParentPromptChain['mode'],
  isBadHabit: boolean,
): string {
  if (mode === 'skip') return t('habits.bulkSkipConfirm')
  if (isBadHabit) return t('habits.autoSlipParentRow')
  return t('habits.bulkLogConfirm')
}

function parentPromptCopy(t: HabitListConfirmDialogsProps['t'], prompt: ParentPromptChain | null) {
  const mode = prompt?.mode ?? 'log'
  const skip = mode === 'skip'
  const slip = !skip && prompt?.habit.isBadHabit === true
  const severalAncestors = prompt !== null && prompt.ancestors.length > 1
  const ask = parentPromptMessage(t, mode, prompt?.habit.isBadHabit === true, prompt?.habit.title ?? '')
  const answer = skip ? t('habits.autoSkipParentConfirm') : slip ? t('habits.autoSlipParentConfirm') : t('habits.autoLogParentConfirm')
  const title = skip ? t('habits.autoSkipParentTitle') : slip ? t('habits.autoSlipParentTitle') : t('habits.autoLogParentTitle')
  if (severalAncestors) return { question: true, severalAncestors, title, message: '', confirmLabel: t('chat.pendingOp.action.applyChanges') }
  return { question: false, severalAncestors, title, message: ask, confirmLabel: answer }
}

export interface ConfirmSheetAdapterProps<TNode> {
  scene?: (typeof HABIT_SHEET_SCENES)[keyof typeof HABIT_SHEET_SCENES]
  open: boolean
  quickOptions?: boolean
  title: string
  message: string
  confirmLabel: string
  confirmDisabled?: boolean
  cancelLabel?: string
  destructive?: boolean
  confirmImmediately?: boolean
  loading?: boolean
  onCancel: () => void
  onCloseComplete?: () => void
  onConfirm: () => void
  children?: TNode
}

export function createHabitListConfirmDialogs<TNode, TElement extends TNode = TNode>({
  createElement,
  Fragment,
  useState,
  ConfirmSheet,
  renderAncestorList,
}: {
  createElement: (type: unknown, props?: Record<string, unknown> | null, ...children: TNode[]) => TElement
  Fragment: unknown
  useState: StateHook
  ConfirmSheet: (props: ConfirmSheetAdapterProps<TNode>) => TNode
  renderAncestorList: (props: {
    sheetPrompt: ParentPromptChain
    open: boolean
    t: HabitListConfirmDialogsProps['t']
    onSelectParentAncestor: (index: number, checked: boolean) => void
  }) => TNode
}) {
  function ParentPromptConfirmation({
    t,
    parentPrompt,
    onSelectParentAncestor,
    onConfirmParent,
    onCancelParent,
  }: Readonly<Pick<HabitListConfirmDialogsProps, 't' | 'parentPrompt' | 'onSelectParentAncestor' | 'onConfirmParent' | 'onCancelParent'>>): TElement {
    const [parentSheet, setParentSheet] = useState({ prompt: parentPrompt, closed: false })
    if (parentSheet.prompt?.habit.id !== parentPrompt?.habit.id && (!parentSheet.prompt || parentSheet.closed)) {
      setParentSheet({ prompt: parentPrompt, closed: false })
    }
    const sheetPrompt = parentSheet.prompt?.habit.id === parentPrompt?.habit.id ? parentPrompt : parentSheet.prompt
    const open = parentPrompt !== null && parentSheet.prompt?.habit.id === parentPrompt.habit.id
    const closed = () => setParentSheet((current) => ({ ...current, closed: true }))
    const copy = parentPromptCopy(t, sheetPrompt)
    const child = sheetPrompt && copy.severalAncestors
      ? [renderAncestorList({ sheetPrompt, open, t, onSelectParentAncestor })]
      : []
    return createElement(
      ConfirmSheet,
      {
        scene: HABIT_SHEET_SCENES.allDone,
        key: sheetPrompt?.habit.id ?? 'parent-prompt',
        open,
        quickOptions: copy.question,
        title: copy.title,
        message: copy.message,
        confirmLabel: copy.confirmLabel,
        confirmDisabled: sheetPrompt?.selectedCount === 0,
        cancelLabel: t('common.notNow'),
        onCancel: () => { closed(); onCancelParent() },
        onCloseComplete: closed,
        onConfirm: () => { closed(); onConfirmParent() },
      },
      ...child,
    )
  }

  return function HabitListConfirmDialogs({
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
  }: Readonly<HabitListConfirmDialogsProps>): TElement {
    return createElement(
      Fragment,
      null,
      createElement(ConfirmSheet, {
        open: duplicateHabitName !== null,
        quickOptions: true,
        title: t('habits.duplicateConfirmTitle'),
        message: t('habits.duplicateConfirmMessage', { name: duplicateHabitName ?? '' }),
        confirmLabel: t('habits.duplicateConfirm'),
        onCancel: onCancelDuplicate,
        onConfirm: onConfirmDuplicate,
      }),
      createElement(ParentPromptConfirmation, {
        t,
        parentPrompt,
        onSelectParentAncestor,
        onConfirmParent,
        onCancelParent,
      }),
      createElement(ConfirmSheet, {
        open: showDeleteConfirm,
        title: t('habits.deleteConfirmTitle'),
        message: plural(
          t('habits.deleteListConfirmMessage', {
            name: deleteHabitName,
            count: deleteDescendantCount,
          }),
          deleteDescendantCount,
        ),
        confirmLabel: t('habits.deleteHabit'),
        destructive: true,
        confirmImmediately: true,
        loading: deletePending,
        onCancel: onCancelDelete,
        onCloseComplete: onDeleteClosed,
        onConfirm: onConfirmDelete,
      }),
    )
  }
}
