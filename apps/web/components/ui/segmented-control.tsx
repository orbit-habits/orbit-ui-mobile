'use client'

import type { SegmentedControlProps } from '@orbit/shared/contracts/navigation'
import * as Primitive from '@radix-ui/react-radio-group'
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import * as Menu from './dropdown-menu'
import { ChevronDown } from './icons'
import { observeResize } from '@/lib/shared-resize-observer'

const LINES = [{ fit: 'large', look: 'k-views' }, { fit: 'small', look: 'k-views k-less' }] as const
type Fit = 'large' | 'small' | 'menu'

const KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']

function placeAfter(key: string, place: number, count: number) {
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return (place + (key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1) + count) % count
}

const HANDOFF = 'segmentedFocus'

function leaveFocusForNextControl(label: string, value: string) {
  document.body.dataset[HANDOFF] = `${label}\n${value}`
  queueMicrotask(() => { delete document.body.dataset[HANDOFF] })
}

const widthOf = (line: Element) => line.lastElementChild!.getBoundingClientRect().right - line.firstElementChild!.getBoundingClientRect().left

/** The views of a place, as words in one line. They get smaller, and then fold into a menu, when the line has no room. */
export function SegmentedControl<TValue extends string>({ options, value, onChange, label, disabled = false }: Readonly<SegmentedControlProps<TValue>>) {
  const frame = useRef<HTMLDivElement>(null)
  const pending = useRef<string | null>(null)
  const [fit, setFit] = useState<Fit>('large')
  const labels = options.map((option) => option.label).join('\n')
  useLayoutEffect(() => {
    const element = frame.current!
    const [handoffLabel, value] = (document.body.dataset[HANDOFF] ?? '').split('\n')
    delete document.body.dataset[HANDOFF]
    if (handoffLabel === label && !element.contains(document.activeElement)) element.querySelector<HTMLButtonElement>(`button[role="radio"][value="${value}"]`)?.focus()
    return () => {
      const active = document.activeElement
      if (active instanceof HTMLButtonElement && element.contains(active)) leaveFocusForNextControl(label, active.value)
    }
  }, [label])
  useLayoutEffect(() => {
    const element = frame.current!
    const lines = [...element.querySelectorAll('[data-view-measure]')]
    const measure = () => {
      const room = element.getBoundingClientRect().width
      setFit(LINES.find((_line, index) => widthOf(lines[index]!) <= room)?.fit ?? 'menu')
    }
    const stops = [element, ...lines.flatMap((line) => [...line.children])].map((part) => observeResize(part, measure))
    return () => { for (const stop of stops) stop() }
  }, [labels])
  const select = (next: string) => {
    const option = options.find((candidate) => candidate.value === next && !candidate.disabled)
    if (!option || disabled || option.value === value || pending.current === next) return
    pending.current = next
    queueMicrotask(() => { pending.current = null })
    onChange(option.value)
  }
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !KEYS.includes(event.key)) return
    const enabled = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)')]
    const place = enabled.indexOf(event.target as HTMLButtonElement)
    if (place < 0) return
    const next = enabled[placeAfter(event.key, place, enabled.length)]!
    next.focus()
    select(next.value)
    event.preventDefault()
  }
  const selected = options.find((option) => option.value === value)!
  return (
    <div ref={frame} data-segmented-control="" className="k-views-frame">
      {LINES.map((line) => <div key={line.fit} aria-hidden="true" data-view-measure="" className={line.look}>{options.map((option) => <span key={option.value}>{option.label}</span>)}</div>)}
      {fit === 'menu' ? (
        <Menu.Root>
          <Menu.Trigger disabled={disabled} aria-label={`${label}: ${selected.label}`} className="k-views k-less">
            <span aria-current="true">{selected.label}</span><ChevronDown size={16} aria-hidden="true" />
          </Menu.Trigger>
          <Menu.Content title={label} align="start" items={options.map((option) => ({ id: option.value, label: option.label, checked: option.value === value, disabled: disabled || option.disabled }))} onSelect={select} />
        </Menu.Root>
      ) : (
        <Primitive.Root value={value} onValueChange={select} disabled={disabled} loop tabIndex={-1} onKeyDownCapture={step} aria-label={label} aria-disabled={disabled || undefined} data-disabled={disabled || undefined} className={`k-views${fit === 'small' ? ' k-less' : ''}`}>
          {options.map((option) => (
            <Primitive.Item key={option.value} value={option.value} disabled={disabled || option.disabled} data-selected={option.value === value || undefined}
              tabIndex={option.value === value && !disabled && !option.disabled ? 0 : -1} onClick={(event) => { if (event.detail === 0) select(option.value) }}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.click() } }}>
              {option.label}
            </Primitive.Item>
          ))}
        </Primitive.Root>
      )}
    </div>
  )
}
