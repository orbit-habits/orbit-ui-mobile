import { useId, type ReactNode } from 'react'
import type { ToolPillProps } from '@orbit/shared/contracts/kit'

/** An action of a screen that is not its main one: a 44 high pill with an icon and a word. */
export function ToolPill({ icon: Drawn, trailing, onPress, disabled, name, popup, expanded, proposed, hint, children }: Readonly<ToolPillProps & { children: ReactNode }>) {
  const hintId = useId()
  return (
    <>
    <button type="button" className="k-tool k-press" disabled={disabled} aria-label={name} aria-haspopup={popup ? 'dialog' : undefined} aria-expanded={expanded} aria-describedby={hint ? hintId : undefined} data-proposed={proposed ? '' : undefined} onClick={onPress}>
      {Drawn ? <Drawn size={20} strokeWidth={1.8} aria-hidden="true" /> : null}{children}{trailing}
    </button>
    {hint ? <span id={hintId} hidden>{hint}</span> : null}
    </>
  )
}
