'use client'

import { useSessionNoticeHost } from '@/components/ui/session-notice-host'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { motionPresets } from '@orbit/shared/theme'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { OrbitOverlayLayer } from '@/components/ui/orbit-overlay-layer'
import { useKeyboardViewportOn } from '@/hooks/use-keyboard-viewport'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { readOverlayOpener } from '@/lib/overlay-opener'
import { useUIStore } from '@/stores/ui-store'

const CONTROLS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable]:not([contenteditable="false"])'

const isDrawn = (control: HTMLElement) => !('checkVisibility' in control) || control.checkVisibility({ visibilityProperty: true })

// WHY: the dialog reads the style of each control and of each part above it, only to take the first one, and that lays a page that opens out in the press. This stops at the first control that a person can reach. https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing
function firstControl(root: HTMLElement | null) {
  const controls = root?.querySelectorAll<HTMLElement>(CONTROLS) ?? []
  for (const control of controls) {
    if (control.tabIndex >= 0 && !control.matches(':disabled') && !control.closest('[inert], [hidden]') && isDrawn(control)) return control
  }
  return null
}

interface FlowScreenProps {
  label: string
  onDismiss: () => void
  presentation?: 'overlay' | 'route'
  routeNotice?: boolean
  initialFocus?: () => HTMLElement | null | undefined
  children: ReactNode
}

/** The one host of a one-question flow on web. Every flow mounts inside it. It enters with a CSS animation of opacity and translate: the compositor runs it, so the first frames never wait for the page. */
export function FlowScreen({ presentation = 'overlay', ...props }: Readonly<FlowScreenProps>) {
  if (presentation === 'route') return <FlowScreenRoute {...props} />
  return <FlowScreenOverlay {...props} />
}

function FlowScreenRoute({ label, onDismiss, routeNotice, children }: Readonly<Omit<FlowScreenProps, 'presentation' | 'initialFocus'>>) {
  const regionRef = useRef<HTMLDivElement>(null)
  const id = useId()
  const routeId = `${routeNotice ? 'flow-screen' : 'flow-route'}:${id}`
  // WHY: an automatic invitation waits while an overlay is open, and a person who writes in a flow page must not lose the page to it. https://github.com/orbit-habits/orbit-ui-mobile/blob/main/packages/shared/src/stores/ui-store.ts
  useLayoutEffect(() => {
    useUIStore.getState().registerOpenOverlay(routeId)
    return () => useUIStore.getState().unregisterOpenOverlay(routeId)
  }, [routeId])
  useEffect(() => {
    const dismissOnEscape = (event: KeyboardEvent) => {
      const target = event.target
      const inFlow = target === document.body || (target instanceof Node && regionRef.current?.contains(target) === true)
      if (event.key === 'Escape' && inFlow) onDismiss()
    }
    document.addEventListener('keydown', dismissOnEscape)
    return () => document.removeEventListener('keydown', dismissOnEscape)
  }, [onDismiss])
  return (
    <div ref={regionRef} data-flow-screen="" data-presentation="route" aria-label={label} role="region" className="flex min-h-0 w-full flex-1 flex-col">
      {children}
      {routeNotice ? <FlowNotice flowId={routeId} /> : null}
    </div>
  )
}

function FlowNotice({ flowId }: Readonly<{ flowId: string }>) {
  return <div data-flow-notice="" className="mx-auto w-full max-w-[440px] shrink-0 px-4 pb-4 empty:hidden"><AppToastHost flowId={flowId} /></div>
}

function FlowScreenOverlay({ label, onDismiss, initialFocus, children }: Readonly<Omit<FlowScreenProps, 'presentation' | 'routeNotice'>>) {
  const overlayId = `flow-screen:${useId()}`
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const preset = motionPresets['route-push']
  const timing = reducedMotion ? preset.reducedMotion : preset
  // WHY: the popup lives in a portal, outside the shell that answers the on-screen keyboard, so it answers the keyboard itself. https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport
  const [popup, setPopup] = useState<HTMLDivElement | null>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  const holdPopup = useCallback((element: HTMLDivElement | null) => {
    popupRef.current = element
    setPopup(element)
  }, [])
  // WHY: a field with autoFocus takes the focus before the dialog notes where it was, so the first render notes the control that opened the flow. https://react.dev/reference/react-dom/components/input#props
  const [opener] = useState(readOverlayOpener)
  const finalFocus = () => {
    const active = document.activeElement
    if (active && active !== document.body && !popup?.contains(active)) return false
    return opener?.isConnected ? opener : true
  }
  useKeyboardViewportOn(popup)
  useSessionNoticeHost(popup)
  useLayoutEffect(() => {
    useUIStore.getState().registerOpenOverlay(overlayId)
    return () => useUIStore.getState().unregisterOpenOverlay(overlayId)
  }, [overlayId])
  return (
    <OrbitOverlayLayer>
      <Dialog.Root open modal onOpenChange={(open: boolean) => { if (!open) onDismiss() }}>
        <Dialog.Portal>
          <Dialog.Popup ref={holdPopup} aria-label={label} data-flow-screen="" finalFocus={finalFocus} initialFocus={(opened) => initialFocus?.() ?? (opened === 'touch' && !initialFocus ? popupRef.current : firstControl(popupRef.current)) ?? true} className="fixed inset-0 z-modal flex flex-col bg-[var(--bg)]">
            <div
              data-flow-screen-motion=""
              data-enter-duration={timing.enterDuration}
              style={{ '--flow-enter-ms': `${timing.enterDuration}ms`, '--flow-enter-shift': `${timing.shift}px`, '--flow-enter-ease': `cubic-bezier(${timing.enterEasing.join(',')})` } as CSSProperties}
              className="flow-screen-enter flex min-h-0 flex-1 flex-col pt-[var(--safe-top)] pb-[var(--safe-bottom)]"
            >
              {children}
              <FlowNotice flowId={overlayId} />
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </OrbitOverlayLayer>
  )
}
