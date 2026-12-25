'use client'

import { useCallback, useContext, useEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { useIsClient } from '@/hooks/use-is-client'
import { useShellStore } from '@/stores/shell-store'
import { useModalFocusTrap } from '@/components/shell/use-modal-focus-trap'
import { UpdateAvailableBanner } from '@/components/ui/update-available-banner'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { Paper } from '@/components/kit/paper'
import { SceneSlot } from '@/components/kit/scene-slot'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import { CommandMenu } from './command-menu'
import { CommandPalettePortalContext, type CommandPaletteProps } from './command-palette'

const PALETTE_SCENE: SceneSpec = { act: 'perch', options: { target: 'sheet', x: 0.85, size: 0.62, looks: [['sheet', 0.3, 0.2], ['sheet', 0.3, 0.7]] } }

function useFocusReturn() {
  // WHY: the search field takes the focus with autoFocus before an effect can read which control opened the palette. https://react.dev/reference/react-dom/components/input
  const [opener] = useState(() => document.activeElement)
  useEffect(() => () => {
    // WHY: the page behind is inert until the palette is gone, and an inert control refuses the focus. https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inert
    requestAnimationFrame(() => {
      if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    })
  }, [opener])
}

/**
 * Global command palette (Cmd/Ctrl+K). A token-styled portal overlay wrapping the
 * cmdk menu, dismissed through the shared overlay/escape stack, which also traps
 * Tab inside the panel and restores focus on close. Mounted app-wide, but the
 * menu (and its habit query) only mount while `shell-store.paletteOpen`.
 */
export function CommandPaletteDialog({ navItems, onCreateHabit, modalId, panelRef }: Readonly<CommandPaletteProps & { modalId: string; panelRef: RefObject<HTMLDivElement | null> }>) {
  const t = useTranslations()
  const paletteOpen = useShellStore((state) => state.paletteOpen)
  const setPaletteOpen = useShellStore((state) => state.setPaletteOpen)
  const mounted = useIsClient()
  const registerPortal = useContext(CommandPalettePortalContext)

  const close = useCallback(() => setPaletteOpen(false), [setPaletteOpen])

  useModalFocusTrap(paletteOpen, panelRef)
  useFocusReturn()

  if (!mounted) return null

  const overlay = paletteOpen ? (
    <OrbitOverlayLayer><div
      ref={registerPortal}
      className="z-modal fixed inset-0 flex items-start justify-center pl-[max(var(--orbit-space-16),var(--safe-left))] pr-[max(var(--orbit-space-16),var(--safe-right))] pt-[max(var(--orbit-space-64),var(--safe-top))] md:pt-[max(var(--orbit-space-96),var(--safe-top))]"
    >
      <button
        type="button"
        aria-label={t('common.close')}
        tabIndex={-1}
        className="absolute inset-0 cursor-default orbit-veil"
        onClick={close}
      />
      <Paper
        tone="flip"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('command.title')}
        className="relative flex max-h-[calc(100dvh-max(var(--orbit-space-64),var(--safe-top))-max(var(--orbit-space-16),var(--safe-bottom)))] md:max-h-[calc(100dvh-max(var(--orbit-space-96),var(--safe-top))-var(--orbit-space-48))] w-full max-w-[680px] md:max-w-[760px] flex-col overflow-hidden rounded-[30px] bg-[var(--bg)] px-6 pb-4 pt-6 text-[var(--fg-1)] orbit-palette-card"
      >
        <span data-scene="sheet" aria-hidden="true" className="orbit-sheet-edge" />
        <SceneSlot scene={PALETTE_SCENE} />
        <CommandMenu
          navItems={navItems}
          onCreateHabit={onCreateHabit}
          onClose={close}
        />
        <UpdateAvailableBanner modalId={modalId} />
        <div className="empty:hidden shrink-0 px-4 pb-4" data-shell-notice="">
          <AppToastHost placement="modal" modalId={modalId} />
        </div>
      </Paper>
    </div></OrbitOverlayLayer>
  ) : null

  // react-doctor-disable-next-line no-unguarded-browser-global-in-render-or-hook-init -- reached only after the useIsClient mounted gate returns null on the server; https://github.com/thomasluizon/orbit-ui-mobile/issues/243
  return createPortal(overlay, document.body)
}
