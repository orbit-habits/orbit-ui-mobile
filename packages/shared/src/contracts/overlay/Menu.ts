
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

/** The shape of a menu in a sheet: a choice of one value is a line of words, actions with icons stand in two columns, and the rest is a list. */
export function menuLayout(items: readonly MenuItem[]): MenuLayout {
  if (items.length > 0 && items.every((item) => item.checked !== undefined)) return 'words'
  return items.length > 3 && items.every((item) => item.icon) ? 'grid' : 'rows'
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
