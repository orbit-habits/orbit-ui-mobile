export interface MenuPosition {
  x: number
  y: number
  height?: number
  source: HTMLElement
}

export function menuPosition(event: Pick<MouseEvent, 'target' | 'currentTarget' | 'clientX' | 'clientY'>): MenuPosition | undefined {
  const control = event.target instanceof Element ? event.target.closest<HTMLElement>('a, button') : null
  const source = control ?? (event.currentTarget instanceof HTMLElement ? event.currentTarget.querySelector<HTMLElement>('a, button') : null)
  if (!source) return undefined
  return { x: event.clientX, y: event.clientY, source }
}

export function menuKey(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'target' | 'preventDefault'>, open: (position: MenuPosition) => void) {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  const source = event.target
  if (!(source instanceof HTMLElement)) return
  event.preventDefault()
  if (source.hasAttribute('data-menu-trigger')) {
    source.click()
    return
  }
  const { left, top, height } = source.getBoundingClientRect()
  open({ x: left, y: top, height, source })
}
