'use client'

import { useCallback, useEffect, useRef, type FocusEvent, type ReactNode, type RefObject } from 'react'
import * as Primitive from '@radix-ui/react-dropdown-menu'
import { menuLayout, type MenuItem, type MenuLayout, type MenuProps } from '@orbit/shared/contracts/overlay'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { MenuItemsContext, useMenu } from './dropdown-menu-context'
import { Check } from '@/components/ui/icons'
import { Icon } from '@/components/ui/icon'
import { SwitchTrack } from '@/components/ui/switch'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { pageWidth } from '@/lib/page-width'

const Portal = Primitive.Portal
const SHEET_SIDES = 52
// WHY: the fill of a row of a sheet reaches 12 past its words on each side, so two columns stand 32 apart and each has 8 less room for its label. https://developer.mozilla.org/en-US/docs/Web/CSS/column-gap
const SHEET_FILL_ROOM = 16

export type ContentProps = Omit<MenuProps, 'open' | 'onClose' | 'anchorRef'> & {
  header?: ReactNode
  returnFocus?: () => HTMLElement | null
  restoreFocusOnSelect?: boolean
  /** Runs at the press on a sheet item. `onSelect` waits until the sheet closes. */
  onItemPress?: (id: string) => void
}

function visibleTabStop(element: HTMLElement) {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    const style = getComputedStyle(current)
    if (current.hidden || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false
  }
  return true
}

type LoadedContentProps = ContentProps & { children: ReactNode; firstItemRef: RefObject<HTMLButtonElement | null> }

export function Content({ id, items = [], onSelect, title, shortTitle, titleMode, presentation = 'auto', wideFrom = 900, align = 'end', onItemPress, returnFocus, restoreFocusOnSelect = true, children, firstItemRef }: Readonly<LoadedContentProps>) {
  const { open, close, triggerRef, canRestoreFocus, position } = useMenu()
  const wide = useViewportMatch(`(min-width: ${wideFrom}px)`)
  const selected = useRef(false)
  const restoreFocus = useRef(true)
  const initialFocusPending = useRef(true)
  const contentRef = useCallback((element: HTMLDivElement | null) => { initialFocusPending.current = element !== null }, [])
  const focusInitialItem = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !initialFocusPending.current) return
    initialFocusPending.current = false
    firstItemRef.current?.focus({ preventScroll: true })
  }
  useEffect(() => { if (open) { restoreFocus.current = true; selected.current = false } }, [open])
  const onClose = close
  const onSelectStart = useCallback(() => { selected.current = true; restoreFocus.current = restoreFocusOnSelect }, [restoreFocusOnSelect])
  const activate = useCallback((id: string) => { onSelectStart(); onClose(); onSelect?.(id) }, [onClose, onSelect, onSelectStart])
  const focusDestination = () => {
    const target = position?.source ?? returnFocus?.() ?? triggerRef.current
    const active = target?.ownerDocument.activeElement
    const actionMovedFocus = selected.current && active != null && !active.isSameNode(target?.ownerDocument.body ?? null)
      && !active.isSameNode(target ?? null) && !firstItemRef.current?.closest('[role="menu"]')?.contains(active)
    return canRestoreFocus() && restoreFocus.current && !actionMovedFocus && (target ?? true)
  }
  const restoreAnchoredFocus = () => {
    const target = focusDestination()
    if (typeof target !== 'boolean') {
      restoreFocus.current = false
      target.focus()
    }
  }
  const handleAnchoredEscape = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    if (open) {
      restoreAnchoredFocus()
      return
    }
    // WHY: Radix retains its Escape listener during the closed menu's exit animation. https://github.com/orbit-habits/orbit-tickets/issues/1839
    event.preventDefault()
    dismissTopOverlay('escape')
  }
  if (items.length === 0) return null
  if (presentation === 'sheet' || (presentation === 'auto' && !wide)) {
    if (!open) return null
    return <MenuSheet id={id} layout={menuLayout(items, { width: pageWidth() - SHEET_SIDES - SHEET_FILL_ROOM })} onItemPress={onItemPress} onSelect={activate} onClose={onClose} title={title} shortTitle={shortTitle} titleMode={titleMode} firstItemRef={firstItemRef} onSelectStart={onSelectStart} finalFocus={focusDestination} contentRef={contentRef} onContentFocus={focusInitialItem}>{children}</MenuSheet>
  }
  return <MenuItemsContext.Provider value={activate}><Portal>
    <Primitive.Content ref={contentRef} {...(id ? { id } : {})} aria-label={title} aria-labelledby={undefined} align={position ? 'start' : align} sideOffset={position ? 0 : 8} collisionPadding={8} loop data-paper="flip" className="orbit-menu-panel" data-positioned="" inert={!open} aria-hidden={!open || undefined} onFocus={focusInitialItem} onEscapeKeyDown={handleAnchoredEscape} onPointerDownOutside={(event) => {
      event.detail.originalEvent.preventDefault()
      restoreAnchoredFocus()
    }} onKeyDown={(event) => {
      if (event.key !== 'Tab') return
      event.preventDefault()
      const trigger = position?.source ?? triggerRef.current
      const candidates = Array.from(document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]'))
        .filter((element) => element.tabIndex >= 0 && !element.hasAttribute('disabled') && !element.closest('[role="menu"], [aria-hidden="true"], [inert]') && visibleTabStop(element))
      const index = trigger ? candidates.indexOf(trigger) : -1
      restoreFocus.current = false
      onClose()
      candidates[index + (event.shiftKey ? -1 : 1)]?.focus()
    }} onCloseAutoFocus={(event) => {
      event.preventDefault()
      const target = focusDestination()
      if (typeof target !== 'boolean' && !target.ownerDocument.querySelector('[role="menu"]')) target.focus()
    }}>
      <div className="orbit-menu-items">{children}</div>
    </Primitive.Content>
  </Portal></MenuItemsContext.Provider>
}

function MenuSheet({ id, layout, children, onItemPress, onSelect, onClose, title, shortTitle, titleMode, finalFocus, onSelectStart, firstItemRef, contentRef, onContentFocus }: Readonly<ContentProps & { children: ReactNode; layout: MenuLayout; firstItemRef: RefObject<HTMLButtonElement | null>; onSelectStart: () => void; onClose: () => void; finalFocus: () => boolean | HTMLElement; contentRef: (element: HTMLDivElement | null) => void; onContentFocus: (event: FocusEvent<HTMLDivElement>) => void }>) {
  const { sheetRef, closeSheet } = useSheetHost()
  const activate = useCallback((id: string) => { onSelectStart(); onItemPress?.(id); closeSheet(() => onSelect?.(id)) }, [onSelectStart, onItemPress, closeSheet, onSelect])
  return <MenuItemsContext.Provider value={activate}><div className="contents" onKeyDownCapture={(event) => {
    if (event.key === 'Tab') {
      event.stopPropagation()
    }
  }}><Sheet ref={sheetRef} initialFocus={firstItemRef} open title={titleMode === 'typed' ? title : shortTitle ?? title} titleMode={titleMode} accessibleTitle={title} onClose={() => { const target = finalFocus(); if (typeof target !== 'boolean') target.focus(); onClose() }} finalFocus={finalFocus}>
    <Primitive.Content ref={contentRef} data-menu-sheet="" data-layout={layout} {...(id ? { id } : {})} aria-label={title} aria-labelledby={undefined} loop className="orbit-menu-items" onFocus={onContentFocus} onEscapeKeyDown={(event) => { event.preventDefault(); closeSheet() }} onInteractOutside={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}>
      {children}
    </Primitive.Content>
  </Sheet></div></MenuItemsContext.Provider>
}

function ItemMark({ checked, choice }: Readonly<{ checked: boolean; choice: boolean }>) {
  if (!choice) return <SwitchTrack checked={checked} />
  return checked ? <span className="orbit-menu-check" aria-hidden="true"><Check size={20} strokeWidth={2} /></span> : null
}

export function Item({ item, choice, onActivate, buttonRef, children }: Readonly<{ children: ReactNode; choice: boolean; buttonRef?: RefObject<HTMLButtonElement | null>; item: MenuItem; onActivate: (id: string) => void }>) {
  const { open } = useMenu()
  const disabled = !open || Boolean(item.disabled && !item.badge)
  const props = { disabled, textValue: item.label, onSelect: (event: Event) => { event.preventDefault(); onActivate(item.id) }, 'data-destructive': item.destructive || undefined, className: 'orbit-menu-item' }
  const content = <span className="orbit-menu-content">
    {item.icon ? <Icon name={item.icon} size={20} strokeWidth={2} /> : null}
    {children}
    {item.checked === undefined ? null : <ItemMark checked={item.checked} choice={choice} />}
    {item.badge ? <span className="orbit-menu-value">{item.badge}</span> : null}
  </span>
  const button = <button ref={buttonRef} type="button" disabled={disabled}>{content}</button>
  return item.checked === undefined
    ? <Primitive.Item {...props} asChild>{button}</Primitive.Item>
    : <Primitive.CheckboxItem {...props} checked={item.checked} asChild>{button}</Primitive.CheckboxItem>
}
