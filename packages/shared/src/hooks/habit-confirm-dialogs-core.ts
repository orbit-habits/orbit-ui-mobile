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
  const scene = HABIT_SHEET_SCENES[skip ? 'skip' : slip ? 'slip' : 'allDone']
  if (severalAncestors) return { question: true, scene, severalAncestors, title, message: '', confirmLabel: t('chat.pendingOp.action.applyChanges') }
  return { question: false, scene, severalAncestors, title, message: ask, confirmLabel: answer }
}

export function deleteHabitConfirmMessage(
  t: HabitListConfirmDialogsProps['t'],
  deleteHabitName: string,
  deleteDescendantCount: number,
): string {
  return plural(
    t('habits.deleteListConfirmMessage', {
      name: deleteHabitName,
      count: deleteDescendantCount,
    }),
    deleteDescendantCount,
  )
}

export function createUseParentPromptSheet(useState: StateHook) {
  return function useParentPromptSheet({
    t,
    parentPrompt,
    onConfirmParent,
    onCancelParent,
  }: Pick<HabitListConfirmDialogsProps, 't' | 'parentPrompt' | 'onConfirmParent' | 'onCancelParent'>) {
    const [parentSheet, setParentSheet] = useState({ prompt: parentPrompt, closed: false })
    if (parentSheet.prompt?.habit.id !== parentPrompt?.habit.id && (!parentSheet.prompt || parentSheet.closed)) {
      setParentSheet({ prompt: parentPrompt, closed: false })
    }
    const sheetPrompt = parentSheet.prompt?.habit.id === parentPrompt?.habit.id ? parentPrompt : parentSheet.prompt
    const open = parentPrompt !== null && parentSheet.prompt?.habit.id === parentPrompt.habit.id
    const close = () => setParentSheet((current) => ({ ...current, closed: true }))
    const copy = parentPromptCopy(t, sheetPrompt)
    return {
      sheetPrompt,
      sheetKey: sheetPrompt?.habit.id ?? 'parent-prompt',
      showAncestors: Boolean(sheetPrompt && copy.severalAncestors),
      sheetProps: {
        scene: copy.scene,
        open,
        quickOptions: copy.question,
        title: copy.title,
        message: copy.message,
        confirmLabel: copy.confirmLabel,
        confirmDisabled: sheetPrompt?.selectedCount === 0,
        cancelLabel: t('common.notNow'),
        onCancel: () => { close(); onCancelParent() },
        onCloseComplete: close,
        onConfirm: () => { close(); onConfirmParent() },
      },
    }
  }
}
