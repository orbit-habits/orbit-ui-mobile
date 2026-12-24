import { useEffect, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { useUIStore } from '@/stores/ui-store'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'

interface DiscardChangesSheetProps {
  message?: string
  open: boolean
  onKeepEditing: () => void
  onKeepEditingStart?: () => void
  onDismissDuringClose?: () => void
  onDiscard: () => void
}

/** WHY: the id lets the text that stands at the top of the desk know that this sheet covers it. */
export const DISCARD_OVERLAY_PREFIX = 'discard:'

/** True while a discard sheet is open. */
export function useDiscardSheetOpen(): boolean {
  return useUIStore((state) => state.openOverlayIds.some((id) => id.startsWith(DISCARD_OVERLAY_PREFIX)))
}

/** Guards an unsaved form: discarding the edit is the irreversible act here. */
export function DiscardChangesSheet({
  open,
  message,
  onKeepEditing,
  onKeepEditingStart,
  onDismissDuringClose,
  onDiscard,
}: Readonly<DiscardChangesSheetProps>) {
  const id = `${DISCARD_OVERLAY_PREFIX}${useId()}`
  const register = useUIStore((state) => state.registerOpenOverlay)
  const unregister = useUIStore((state) => state.unregisterOpenOverlay)
  useEffect(() => {
    if (!open) return
    register(id)
    return () => unregister(id)
  }, [open, id, register, unregister])
  const { t } = useTranslation()

  return (
    <ConfirmSheet
      open={open}
      destructive
      safeVariant="primary"
      title={t('common.discardChangesTitle')}
      message={message ?? t('common.discardChangesDescription')}
      cancelLabel={t('common.keepEditing')}
      confirmLabel={t('common.discardChangesAction')}
      onCancelStart={onKeepEditingStart}
      onDismissDuringClose={onDismissDuringClose}
      onCloseComplete={onKeepEditingStart ? onKeepEditing : undefined}
      onCancel={onKeepEditing}
      onConfirm={onDiscard}
    />
  )
}
