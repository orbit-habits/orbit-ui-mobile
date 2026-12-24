'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useShallow } from 'zustand/react/shallow'
import { useThrottleStore } from '@/stores/throttle-store'
import { getQueryClient } from '@/lib/query-client'
import { DesktopWindowBar } from '@/components/desktop-window-bar'
import { FailureScreen } from './failure-screen'
import { OrbitOverlayLayer } from './orbit-overlay-layer'

/** A modal dialog makes the rest of the page inert and covers it, so the screen draws its own desktop window bar, after its content as the root layout does. */
export function ThrottleScreen() {
  const { error, clear } = useThrottleStore(useShallow((state) => ({ error: state.error, clear: state.clear })))
  const t = useTranslations()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (error) dialog.current?.showModal()
    else dialog.current?.close()
  }, [error])
  return (
    <dialog ref={dialog} aria-label={t('errorScreen.throttleTitle')} onCancel={(event) => event.preventDefault()}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none border-0 bg-[var(--bg)] p-0 pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)] text-[var(--fg-1)]">
      <OrbitOverlayLayer active={Boolean(error)}>
        {error ? <>
          <FailureScreen error={error} retry={async () => {
            clear()
            await getQueryClient().refetchQueries({ type: 'active' })
          }} />
          <DesktopWindowBar />
        </> : null}
      </OrbitOverlayLayer>
    </dialog>
  )
}
