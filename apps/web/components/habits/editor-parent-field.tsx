'use client'

import { useTranslations } from 'next-intl'
import { ListRow } from '@/components/ui/list-row'
import type { useEditorParent } from '@/hooks/use-editor-parent'
import { MoveParentOverlay } from './habit-list/move-parent-overlay'

/** The row names the parent in the person's words under its question, and its picker title is a question. */
export function EditorParentField({ parent, disabled, onRetryDetail }: Readonly<{ parent: ReturnType<typeof useEditorParent>; disabled: boolean; onRetryDetail: () => void }>) {
  const t = useTranslations()
  const label = t('habits.flow.optional.parentRow')
  return <>
    <ListRow title={label} accessibilityLabel={`${label}, ${parent.value}`} value={parent.value} valueTextMode="personal" wrapValue placement="field" disabled={disabled} onClick={parent.show} />
    <MoveParentOverlay t={t} open={parent.open} isMoving={false} selectionOnly selectionTitle={t('habits.flow.optional.parentPicker')}
      movingHabitTitle={null} movingHabitParentId={parent.baseline}
      options={disabled ? [] : parent.options} selectedMoveParentId={parent.selected}
      inventoryState={parent.state} onRetryInventory={() => { void parent.retry(); onRetryDetail() }}
      canSubmit={false} onClose={parent.close} onConfirm={() => {}} onSelectOption={parent.select} />
  </>
}
