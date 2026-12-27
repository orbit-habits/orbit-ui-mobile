'use client'

import { createElement, lazy, useEffect, useState, type ComponentType } from 'react'
import { onFirstInput } from '@/lib/first-input'
import { rowsEngine } from './rows-engine'
import type { VirtualRow, VirtualRows, VirtualRowsProps } from './virtual-rows'

type Engine = typeof VirtualRows
type AnyRows = ComponentType<VirtualRowsProps<VirtualRow>>

let request: Promise<Engine> | null = null
let waiting: AnyRows | null = null
let loaded = false

function resetIfCleared() {
  if (!rowsEngine.current && loaded) {
    loaded = false
    request = null
    waiting = null
  }
}

function loadRows() {
  resetIfCleared()
  request ??= import('./virtual-rows').then((module) => {
    loaded = true
    rowsEngine.current ??= module.VirtualRows
    return module.VirtualRows
  }, (error: unknown) => {
    request = null
    waiting = null
    throw error
  })
  return request
}

// WHY: React.lazy suspends on its child fiber instead of calling use() in LateRows, so replaying after rowsEngine.current fills logs no conditional-use error and synchronous act() renders set no didUsePromise flag. https://react.dev/warnings/conditional-use-of-use
function waitingRows(): AnyRows {
  resetIfCleared()
  waiting ??= lazy(() => loadRows().then((VirtualRows) => ({ default: VirtualRows as AnyRows })))
  return waiting
}

/** Brings the engine of the long lists with the first input of the person, so the first page opens without it and a list that opens later renders at once. */
export function useEarlyRows() {
  useEffect(() => onFirstInput(() => {
    void loadRows().catch((error: unknown) => {
      window.dispatchEvent(new ErrorEvent('error', { error, message: String(error), cancelable: true }))
    })
  }), [])
}

/** `VirtualRows` for a page that also shows a view without rows. It renders at once when any part of the app already brought the engine, and else it waits in the nearest `Suspense`. A list that never had a row draws nothing and never asks for the engine, on the server and in the browser alike. */
export function LateRows<Row extends VirtualRow>(props: Readonly<VirtualRowsProps<Row>>) {
  const filled = props.rows.length > 0
  const [drawn, setDrawn] = useState(filled)
  if (filled && !drawn) setDrawn(true)
  if (!filled && !drawn) return null
  return createElement((rowsEngine.current ?? waitingRows()) as ComponentType<VirtualRowsProps<Row>>, props)
}
