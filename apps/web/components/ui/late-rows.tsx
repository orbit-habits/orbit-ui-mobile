'use client'

import { createElement, use, useEffect, useState, type ComponentType } from 'react'
import { onFirstInput } from '@/lib/first-input'
import { rowsEngine } from './rows-engine'
import type { VirtualRow, VirtualRows, VirtualRowsProps } from './virtual-rows'

type Engine = typeof VirtualRows
type EngineRequest = Promise<Engine> & { status?: 'pending' | 'fulfilled' | 'rejected'; value?: Engine }

let request: EngineRequest | null = null

// WHY: React requires a render that suspended on use() to call use() again when it replays, even after virtual-rows sets rowsEngine.current. https://react.dev/warnings/conditional-use-of-use
function loadRows(): Promise<Engine> {
  if (request?.status === 'rejected') {
    const failed = request
    request = null
    return failed
  }
  if (request?.status === 'fulfilled' && (!rowsEngine.current || request.value !== rowsEngine.current)) request = null
  if (!request && rowsEngine.current) {
    request = Object.assign(Promise.resolve(rowsEngine.current), { status: 'fulfilled' as const, value: rowsEngine.current })
  }
  request ??= import('./virtual-rows').then((module) => {
    rowsEngine.current ??= module.VirtualRows
    if (request && request.status === undefined) {
      request.status = 'fulfilled'
      request.value = module.VirtualRows
    }
    return module.VirtualRows
  }, (error: unknown) => {
    if (request?.status === undefined) request = null
    throw error
  })
  return request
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
  return createElement(use(loadRows()) as ComponentType<VirtualRowsProps<Row>>, props)
}
