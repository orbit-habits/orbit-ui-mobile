'use client'

import type { ReactNode } from 'react'
import type { SheetProps } from '@orbit/shared/contracts/overlay'
import { useTranslations } from 'next-intl'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useIsDesktop } from '@/hooks/use-is-desktop'
import { useCallback, useEffect, useRef, useState } from 'react'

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
  inlineActions?: boolean
  quickOptions?: boolean
  confirmImmediately?: boolean
  loading?: boolean
  scene?: SceneSpec
  onCloseComplete?: () => void
  onCancelStart?: () => void
  onCancel: () => void
  onConfirm: () => void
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
  inlineActions = false,
  quickOptions = false,
  confirmImmediately = false,
  loading = false,
  scene,
  onCloseComplete,
  onCancelStart,
  onCancel,
  onConfirm,
}: Readonly<ConfirmSheetProps>) {
  const t = useTranslations()
  const isDesktop = useIsDesktop()
  const { sheetRef, closeSheet } = useSheetHost()
  const cancelRef = useRef<HTMLButtonElement>(null)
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
    if (lifecycle.closing) closeSheet(finishControlledClose)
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
    <PillButton variant={destructive ? 'primary' : 'ghost'} size="sm" minimumHeight={minimumActionHeight} buttonRef={cancelRef} disabled={actionsDisabled} onClick={cancel}>{cancelLabel ?? t(quickOptions ? 'common.notNow' : 'common.cancel')}</PillButton>
  )
  const confirmButton = (
    <PillButton
      variant={destructive ? 'destructive' : inlineActions && isDesktop ? 'secondary' : 'primary'}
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
      scene={scene}
      kind={sheetKind(children)}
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
          {message ? <p className="orbit-sheet-lead break-words">{message}</p> : null}
          {children}
        </>
      )}
    </Sheet>
  )
}

function sheetKind(children: ReactNode) {
  return children == null ? 'question' : undefined
}

interface QuestionBodyProps {
  message: string
  children?: ReactNode
}

function QuestionBody({ message, children }: Readonly<QuestionBodyProps>) {
  if (!message && !children) return null
  return (
    <div className="flex flex-col gap-6">
      {message ? <p className="orbit-sheet-lead break-words">{message}</p> : null}
      {children}
    </div>
  )
}
