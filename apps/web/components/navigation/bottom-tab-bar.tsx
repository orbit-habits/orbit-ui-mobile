'use client'

import { TAB_BAR_LABEL_MAX_FONT_SCALE, type TabBarItem, type TabBarProps } from '@orbit/shared/contracts/navigation'
import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'
import { Plus } from '@/components/ui/icons'

interface BottomTabBarProps extends Omit<TabBarProps, 'items'> {
  items: readonly (TabBarItem & { href: string })[]
  createLabel: string
  createRefusal?: ReactNode
  onCreate: () => void
  talkLabel?: string
  onTalk?: () => void
}

interface Preview { item: TabBarItem; container: HTMLElement }

const HOLD = 500

function textIsCapped(target: Element) {
  return Number.parseFloat(getComputedStyle(target.ownerDocument.documentElement).fontSize) / 16 > TAB_BAR_LABEL_MAX_FONT_SCALE
}

function useLargeTextPreview() {
  const [held, setHeld] = useState<Preview | null>(null)
  const [focused, setFocused] = useState<Preview | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const suppressClick = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [])
  const release = () => { clearTimeout(timer.current); setHeld(null) }
  return {
    preview: held ?? focused,
    consumeClick: (event: SyntheticEvent<HTMLAnchorElement, MouseEvent>) => {
      if (event.nativeEvent.detail === 0 || !suppressClick.current) return false
      suppressClick.current = false
      return true
    },
    handlers: (item: TabBarItem) => ({
      onPointerDown: (event: PointerEvent<HTMLAnchorElement>) => {
        release()
        suppressClick.current = false
        const target = event.currentTarget
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !textIsCapped(target)) return
        timer.current = setTimeout(() => { suppressClick.current = true; setHeld({ item, container: target.ownerDocument.body }) }, HOLD)
      },
      onPointerUp: release,
      onPointerCancel: release,
      onPointerLeave: release,
      onFocus: (event: FocusEvent<HTMLAnchorElement>) => {
        if (event.currentTarget.matches(':focus-visible') && textIsCapped(event.currentTarget)) setFocused({ item, container: event.currentTarget.ownerDocument.body })
      },
      onBlur: () => { release(); setFocused(null) },
      onKeyDown: (event: { key: string }) => { if (event.key === 'Escape') { release(); setFocused(null) } },
      onContextMenu: (event: SyntheticEvent) => { if (suppressClick.current) event.preventDefault() },
    }),
  }
}

/** The way round the app: four icons, with the create button in their middle. Orbit waits there when it has no other work. */
export function BottomTabBar({ items, activeId, onSelect, label, createLabel, createRefusal, onCreate, talkLabel, onTalk }: Readonly<BottomTabBarProps>) {
  const { preview, consumeClick, handlers } = useLargeTextPreview()
  const middle = Math.ceil(items.length / 2)
  const tab = (item: BottomTabBarProps['items'][number]) => {
    const active = item.id === activeId
    return (
      <a
        key={item.id}
        href={item.href}
        aria-label={item.label}
        data-habit-create-navigation=""
        aria-current={active ? 'page' : undefined}
        data-active={active || undefined}
        className={`k-tab${active ? ' k-on' : ''}`}
        {...handlers(item)}
        onClick={(event) => {
          if (consumeClick(event)) { event.preventDefault(); return }
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onSelect(item.id)
        }}
      >
        {item.icon({ active })}
      </a>
    )
  }
  return (
    <div data-tab-bar-surface="" className="k-bar-surface">
      <div aria-live="polite" aria-atomic="true" className="k-bar-note">{createRefusal}</div>
      <nav data-tab-items="" data-scene="bar" aria-label={label} className="k-bar">
        {items.slice(0, middle).map(tab)}
        <button type="button" data-scene="plus" className="k-plus" aria-label={createLabel} onClick={onCreate}>
          <span className="k-full"><Plus size={20} strokeWidth={2.6} aria-hidden="true" /></span>
          <i><Plus size={16} strokeWidth={3} aria-hidden="true" /></i>
        </button>
        {onTalk ? <button type="button" className="k-plus-talk" aria-label={talkLabel} onClick={onTalk} /> : null}
        {items.slice(middle).map(tab)}
      </nav>
      {preview ? createPortal(
        <div className="pointer-events-none fixed inset-0 z-tooltip flex items-center justify-center p-4">
          <div role="tooltip" data-paper="flip" className="flex max-w-full flex-col items-center gap-3 rounded-[22px] px-8 py-6 text-[1.5rem] font-medium [&_svg]:size-12">{preview.item.icon({ active: preview.item.id === activeId })}{preview.item.label}</div>
        </div>, preview.container) : null}
    </div>
  )
}
