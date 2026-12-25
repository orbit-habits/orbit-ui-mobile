import type { ReactNode } from 'react'
import type { SheetProps } from '@orbit/shared/contracts/overlay'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Lead } from '@/components/kit/words'

const DESKTOP_WIDTH = 768

interface ConfirmSheetProps {
  open: boolean
  title: string
  titleMode?: SheetProps['titleMode']
  children?: ReactNode
  confirmDisabled?: boolean
  message: string
  confirmLabel: string
  cancelLabel?: string
  minimumActionHeight?: number
  destructive?: boolean
  safeVariant?: 'ink' | 'primary'
  inlineActions?: boolean
  quickOptions?: boolean
  confirmImmediately?: boolean
  loading?: boolean
  scene?: SceneSpec
  onCloseComplete?: () => void
  onCancelStart?: () => void
  onDismissDuringClose?: () => void
  onCancel: () => void
  onConfirm: () => void
}

function confirmVariant(destructive: boolean, quiet: boolean) {
  if (destructive) return 'destructive'
  return quiet ? 'secondary' : 'primary'
}

/** The confirmation surface for actions that cannot currently be undone. */
export function ConfirmSheet({
  open,
  title,
  titleMode = 'label',
  message,
  children,
  confirmDisabled = false,
  confirmLabel,
  cancelLabel,
  minimumActionHeight,
  destructive = false,
  safeVariant = 'ink',
  inlineActions = false,
  quickOptions = false,
  confirmImmediately = false,
  loading = false,
  scene,
  onCloseComplete,
  onCancelStart,
  onDismissDuringClose,
  onCancel,
  onConfirm,
}: Readonly<ConfirmSheetProps>) {
  const { t } = useTranslation()
  const { sheetRef, closeSheet } = useSheetHost()
  const { width } = useWindowDimensions()
  const cancelRef = useRef<View>(null)
  const onCloseCompleteRef = useRef(onCloseComplete)
  useEffect(() => { onCloseCompleteRef.current = onCloseComplete }, [onCloseComplete])
  const [lifecycle, setLifecycle] = useState({
    lastOpen: open, mounted: open, closing: false, generation: 0,
  })
  if (open !== lifecycle.lastOpen) {
    setLifecycle({
      ...lifecycle,
      lastOpen: open,
      mounted: open || lifecycle.mounted,
      closing: lifecycle.closing || (!open && lifecycle.mounted),
    })
  }

  const finishControlledClose = useCallback(() => {
    setLifecycle((current) => current.closing ? ({
      ...current,
      mounted: current.lastOpen,
      closing: false,
      generation: current.generation + 1,
    }) : current)
    onCloseCompleteRef.current?.()
  }, [])

  useEffect(() => {
    // WHY: a rejected dismiss() must still finish the close; unmounting drops and dismisses the native view. https://github.com/lodev09/react-native-true-sheet/blob/v4.0.1/android/src/main/java/com/lodev09/truesheet/TrueSheetView.kt#L203-L219
    if (lifecycle.closing) closeSheet(finishControlledClose, finishControlledClose)
  }, [lifecycle.closing, closeSheet, finishControlledClose])

  if (!lifecycle.mounted) return null

  const closable = !destructive && !quickOptions
  const actionsDisabled = lifecycle.closing || !open || loading
  const cancel = () => {
    if (actionsDisabled) return
    if (onCancelStart) onCancelStart()
    else closeSheet()
  }
  const confirm = () => {
    if (actionsDisabled || confirmDisabled) return
    if (confirmImmediately) {
      onConfirm()
      return
    }
    closeSheet(() => { setLifecycle((current) => ({ ...current, mounted: false })); onConfirm() })
  }
  const cancelButton = (
    <PillButton variant={destructive ? safeVariant : 'ghost'} size="sm" minimumHeight={minimumActionHeight} buttonRef={cancelRef} disabled={actionsDisabled} onClick={cancel}>{cancelLabel ?? t(quickOptions ? 'common.notNow' : 'common.cancel')}</PillButton>
  )
  const confirmButton = (
    <PillButton
      variant={confirmVariant(destructive, inlineActions && width >= DESKTOP_WIDTH)}
      size="sm"
      minimumHeight={minimumActionHeight}
      disabled={actionsDisabled || confirmDisabled}
      loading={loading}
      onClick={confirm}
    >
      {confirmLabel}
    </PillButton>
  )

  return (
    <Sheet
      key={lifecycle.generation}
      ref={sheetRef}
      initialFocus={destructive ? cancelRef : undefined}
      open
      onBackPress={!open ? onDismissDuringClose : undefined}
      scene={scene}
      closable={closable}
      title={title}
      titleMode={titleMode}
      onClose={() => {
        if (actionsDisabled) {
          finishControlledClose()
          return
        }
        setLifecycle((current) => ({ ...current, mounted: false }))
        onCancel()
      }}
      actions={(
        <>
          {destructive || !closable || cancelLabel ? cancelButton : null}{confirmButton}
        </>
      )}
    >
      {quickOptions ? (
        <QuestionBody message={message}>{children}</QuestionBody>
      ) : (
        <>
          {message ? <Lead>{message}</Lead> : null}
          {children}
        </>
      )}
    </Sheet>
  )
}

interface QuestionBodyProps {
  message: string
  children?: ReactNode
}

function QuestionBody({ message, children }: Readonly<QuestionBodyProps>) {
  if (!message && !children) return null
  return (
    <View style={styles.question}>
      {message ? <Lead>{message}</Lead> : null}
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  question: { gap: 24 },
})
