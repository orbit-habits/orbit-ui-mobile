'use client'

import { useCallback, useEffect, useState } from 'react'
import { getModalError, type AppToastItem } from '@orbit/shared/stores'
import { ActionRow } from './action-row'
import { ErrorState } from './error-state'
import { PillButton } from './pill-button'
import { IconButton } from './icon-button'
import { X } from './icons'
import { useTranslations } from 'next-intl'
import { AnimatePresence } from 'motion/react'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useUIStore } from '@/stores/ui-store'
import { onFirstInput } from '@/lib/first-input'
import { loadToast } from '@/lib/load-toast'

/** Draws the current toast. While a flow covers the shell, only the host of the top flow draws it, because the shell is inert behind it. A `page` host inside a full-window dialog names that dialog, and the toast floats over it with no move of the page. */
export function AppToastHost({ placement = 'slot', modalId, flowId }: Readonly<{ placement?: 'slot' | 'page' | 'modal'; modalId?: string; flowId?: string }>) {
  const [presentation, setPresentation] = useState<typeof import('@/components/ui/toast') | null>(null)
  const currentToast = useAppToastStore((state) => state.currentToast)
  const queue = useAppToastStore((state) => state.queue)
  const waits = currentToast !== null
  useEffect(() => {
    if (presentation) return
    let mounted = true
    const load = () => {
      void loadToast().then(module => {
        if (mounted) setPresentation(module)
      }).catch((error: unknown) => {
        window.dispatchEvent(new ErrorEvent('error', { error, message: String(error), cancelable: true }))
      })
    }
    const stop = waits ? load() : onFirstInput(load)
    window.addEventListener('online', load)
    return () => {
      mounted = false
      window.removeEventListener('online', load)
      stop?.()
    }
  }, [presentation, queue, waits])
  const triggerAction = useAppToastStore((state) => state.triggerAction)
  const dismissToast = useAppToastStore((state) => state.dismissToast)
  const toastId = currentToast?.id
  const dismiss = useCallback(() => { if (toastId !== undefined) dismissToast(toastId) }, [dismissToast, toastId])
  const activeModalId = useUIStore((state) => [...state.openOverlayIds].reverse().find((id) => id.startsWith('modal:')))
  const activeFlowId = useUIStore((state) => [...state.openOverlayIds].reverse().find((id) => id.startsWith('flow-screen:')))
  if (placement === 'modal') {
    const error = getModalError({ currentToast, queue })
    return modalId && activeModalId === modalId && error ? <ModalErrorNotice item={error} /> : null
  }
  if (activeModalId !== modalId || activeFlowId !== flowId) return null
  const toast = currentToast?.toast
  const hostedToast = toast && (toast.kind === 'neutral' || toast.kind === 'lost') && toast.actionLabel
    ? { ...toast, onAction: triggerAction }
    : toast

  const content = presentation && currentToast && hostedToast ? <presentation.Toast key={currentToast.id} {...hostedToast} onDismiss={dismiss} /> : null
  if (placement !== 'page') return <AnimatePresence>{content}</AnimatePresence>
  return (
    <div className="pointer-events-none fixed left-[var(--safe-left)] right-[var(--safe-right)] bottom-0 z-toast mx-auto max-w-[440px] px-4 pb-[var(--safe-bottom)] [&>*]:pointer-events-auto" data-toast-page-host="">
      <AnimatePresence>{content}</AnimatePresence>
    </div>
  )
}

function ModalErrorNotice({ item }: Readonly<{ item: AppToastItem }>) {
  const t = useTranslations()
  const dismissToast = useAppToastStore(state => state.dismissToast)
  const triggerAction = useAppToastStore(state => state.triggerAction)
  return <ErrorState message={item.toast.message} action={<ActionRow>
    {item.toast.actionLabel ? <PillButton size="sm" onClick={() => triggerAction(item.id)}>{item.toast.actionLabel}</PillButton> : null}
    <IconButton label={t('common.close')} onClick={() => dismissToast(item.id)}><X size={20} aria-hidden="true" /></IconButton>
  </ActionRow>} />
}
