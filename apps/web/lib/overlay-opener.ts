/**
 * The control that opens a window. Read it in the first render of the window, before a field of the window takes the focus.
 * An entry of a menu goes away with its menu, so the button of the menu stands for it.
 */
export function readOverlayOpener(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const active = document.activeElement
  const menu = active?.closest('[role="menu"]')
  const opener = menu ? document.querySelector(`[aria-controls="${menu.id}"]`) : active
  return opener instanceof HTMLElement && opener !== document.body ? opener : null
}
