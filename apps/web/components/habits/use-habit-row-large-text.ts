'use client'

import { useCallback, useLayoutEffect, useState, useSyncExternalStore, type RefCallback } from 'react'
import { flushSync } from 'react-dom'
import { getHabitInlineDepthLimit, habitRowMetaNeedsSupportingLine } from '@orbit/shared/utils'

const listeners = new Set<() => void>()
let scale = 1
let stop: (() => void) | null = null
let declared = ''

function readTextScale() {
  const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
  return rootSize > 16 ? rootSize / 16 : 1
}

const declaredSize = () => `${document.documentElement.className}|${document.documentElement.style.fontSize}`

function refreshIfDeclared() {
  const next = declaredSize()
  if (next === declared) return
  declared = next
  refresh()
}

function refresh() {
  const next = readTextScale()
  if (next === scale) return
  scale = next
  for (const listener of listeners) listener()
}

function watch() {
  declared = declaredSize()
  scale = readTextScale()
  const observer = new MutationObserver(refreshIfDeclared)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] })
  window.addEventListener('resize', refresh)
  return () => {
    observer.disconnect()
    window.removeEventListener('resize', refresh)
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  stop ??= watch()
  return () => {
    listeners.delete(onChange)
    if (listeners.size > 0) return
    stop?.()
    stop = null
  }
}

function textScale() {
  if (!stop) scale = readTextScale()
  return scale
}

export function useHabitInlineDepthLimit() {
  const [contentWidth, setContentWidth] = useState<number>()
  const measureRef = useCallback((element: HTMLElement | null) => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setContentWidth(entry!.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const fontScale = useSyncExternalStore(subscribe, textScale, () => 1)
  const maxInlineDepth = getHabitInlineDepthLimit(320, fontScale, contentWidth)
  return { maxInlineDepth, measureRef, largeText: fontScale > 1.3 }
}

export function useHabitRowSupportingMeta(depth: number) {
  const { maxInlineDepth, measureRef, largeText } = useHabitInlineDepthLimit()
  return { supportingMeta: largeText || depth > 0 && depth >= maxInlineDepth, measureRef, largeText }
}

/** Measures the title block and the metadata tokens for `habitRowMetaNeedsSupportingLine`. */
export function useHabitRowMetadataFit(signature: string, largeText: boolean, measureRef: RefCallback<HTMLDivElement>, hasDescription: boolean) {
  const [row, setRow] = useState<HTMLDivElement | null>(null)
  const rowRef = useCallback((element: HTMLDivElement | null) => {
    setRow(element)
    const cleanup = measureRef(element)
    return () => {
      cleanup?.()
      setRow(null)
    }
  }, [measureRef])
  const [narrow, setNarrow] = useState(false)
  useLayoutEffect(() => {
    if (!row) return
    const content = row.querySelector('[data-habit-row-title-block]')
    const tokens = Array.from(row.querySelectorAll('[data-habit-row-meta-token]'))
    if (!content) return
    const widths = new Map<Element, number>()
    // WHY: the browser hands the sizes over, so a list that draws its rows never makes it place the whole page again for each of them. https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserverEntry/borderBoxSize
    const observer = new ResizeObserver((entries) => {
      for (const { target, borderBoxSize } of entries) widths.set(target, borderBoxSize[0]!.inlineSize)
      const available = widths.get(content) ?? 0
      if (available <= 0) return
      const next = habitRowMetaNeedsSupportingLine(tokens.map((token) => widths.get(token) ?? 0), available, hasDescription)
      // WHY: the sizes come before the paint, so a row that needs two lines has them in its first picture. https://react.dev/reference/react-dom/flushSync
      if (next !== narrow) flushSync(() => setNarrow(next))
    })
    for (const element of [content, ...tokens]) observer.observe(element)
    return () => observer.disconnect()
  }, [row, signature, largeText, narrow, hasDescription])
  return { rowRef, narrow }
}
