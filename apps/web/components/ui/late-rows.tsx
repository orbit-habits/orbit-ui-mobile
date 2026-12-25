'use client'

import { createElement, use, useEffect, type ComponentType } from 'react'
import { onFirstInput } from '@/lib/first-input'
import { rowsEngine } from './rows-engine'
import type { VirtualRow, VirtualRows, VirtualRowsProps } from './virtual-rows'

type Engine = typeof VirtualRows

let request: Promise<Engine> | null = null

function loadRows() {
  request ??= import('./virtual-rows').then((module) => module.VirtualRows, (error: unknown) => {
    request = null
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

/** `VirtualRows` for a page that also shows a view without rows. It renders at once when any part of the app already brought the engine, and else it waits in the nearest `Suspense`. An empty list never asks for the engine. */
export function LateRows<Row extends VirtualRow>(props: Readonly<VirtualRowsProps<Row>>) {
  if (!rowsEngine.current && props.rows.length === 0) return null
  return createElement((rowsEngine.current ?? use(loadRows())) as ComponentType<VirtualRowsProps<Row>>, props)
}
