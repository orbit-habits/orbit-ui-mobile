import { labelRatio } from '../../utils/title-fit'

export interface MenuItem {
  id: string
  label: string
  icon?: string
  destructive?: boolean
  /** Whether the item is on. In a menu where each item has it, the items are the values of one choice. In another menu, the item is a switch. */
  checked?: boolean
  disabled?: boolean
  badge?: string
}

export type MenuLayout = 'words' | 'grid' | 'rows'

const GRID = { gap: 16, mark: 32, size: 15 }

/**
 * The shape of a menu in a sheet: a choice of one value is a line of words, actions with icons stand in two columns, and the rest is a list.
 * `room` is the width of the items and the scale of the letters. Where one label does not fit in half of it, the actions are a list, so that no label breaks.
 */
export function menuLayout(items: readonly MenuItem[], room: Readonly<{ width: number; fontScale?: number }> = { width: Infinity }): MenuLayout {
  if (items.length > 0 && items.every((item) => item.checked !== undefined)) return 'words'
  const cell = (room.width - GRID.gap) / 2 - GRID.mark
  return items.length > 3 && items.every((item) => item.icon && labelRatio(item.label) * GRID.size * (room.fontScale ?? 1) <= cell) ? 'grid' : 'rows'
}

interface MenuBaseProps {
  id?: string
  open?: boolean
  items?: readonly MenuItem[]
  onSelect?: (id: string) => void
  onClose?: () => void
  title?: string
  titleMode?: 'label' | 'typed'
  shortTitle?: string
  align?: 'start' | 'end'
}

export interface AutomaticMenuProps extends MenuBaseProps {
  presentation?: 'auto'
  anchorRef?: React.RefObject<unknown>
  wideFrom?: number
}

export interface SheetMenuProps extends MenuBaseProps {
  presentation: 'sheet'
  anchorRef?: never
  wideFrom?: never
}

export interface AnchoredMenuProps extends MenuBaseProps {
  presentation: 'anchored'
  anchorRef: React.RefObject<unknown>
  wideFrom?: never
}

/** One menu with a presentation discriminated by width or by the explicit presentation override. */
export type MenuProps = AutomaticMenuProps | SheetMenuProps | AnchoredMenuProps
