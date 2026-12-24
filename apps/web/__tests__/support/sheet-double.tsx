import { useCallback, useImperativeHandle, useState, type Ref } from 'react'
import type { SheetProps } from '@orbit/shared/contracts/overlay'
import { ActionRow } from '@/components/ui/action-row'
import type { SheetHandle } from '@/hooks/use-sheet-host'

interface SheetDoubleProps extends SheetProps {
  ref?: Ref<SheetHandle>
}

let pendingDismissal: (() => void) | null = null
let deferDismissal = false

/**
 * The real sheet finishes its dismissal asynchronously and only then runs the
 * close path. The double runs it at once by default, so a test that does not
 * care about that gap stays simple. Turn `defer` on to hold the dismissal and
 * prove that nothing runs before it completes.
 */
export const sheetTestControls = {
  defer(next: boolean) {
    deferDismissal = next
    pendingDismissal = null
  },
  completeDismissal() {
    const finish = pendingDismissal
    pendingDismissal = null
    finish?.()
  },
  get isDismissPending() {
    return pendingDismissal !== null
  },
}


/**
 * The one test double for `Sheet`. It is typed against the shared contract, so
 * a test cannot assert a prop the real sheet does not take. Import it through
 * `vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))`.
 */
export function Sheet({ title, accessibleTitle, actions, onClose, onAttemptDismiss, children, ref }: Readonly<SheetDoubleProps>) {
  const [presented, setPresented] = useState(true)
  const requestClose = useCallback(
    (exitAction?: () => void) => {
      const finish = () => {
        if (exitAction) {
          exitAction()
          return
        }
        onClose?.()
      }
      if (deferDismissal) {
        setPresented(false)
        pendingDismissal = finish
        return
      }
      finish()
    },
    [onClose],
  )

  useImperativeHandle(ref, () => ({ requestClose }), [requestClose])

  return (
    <div
      role="dialog"
      aria-label={accessibleTitle ?? title}
      aria-hidden={presented ? undefined : true}
      data-testid="sheet"
    >
      {title ? <h2>{title}</h2> : null}
      {onClose || onAttemptDismiss ? (
        <button type="button" onClick={() => { if (onClose) requestClose(); else onAttemptDismiss?.() }}>
          close-overlay
        </button>
      ) : null}
      <div data-slot="sheet-body">{children}</div>
      <div data-slot="sheet-actions">{actions ? <ActionRow>{actions}</ActionRow> : null}</div>
    </div>
  )
}
