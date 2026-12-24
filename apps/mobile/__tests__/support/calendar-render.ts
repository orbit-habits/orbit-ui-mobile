import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { newHabitDetailClient, settle } from './habit-detail-api'

const mounted: ReactTestRenderer[] = []
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Mounts a screen of the calendar on the real query client. `settled: false` returns at once, while the first read is still on its way. */
export async function renderCalendar(screen: React.ReactElement, { settled = true }: { settled?: boolean } = {}): Promise<{ tree: ReactTestRenderer; client: QueryClient }> {
  const client = newHabitDetailClient()
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(React.createElement(QueryClientProvider, { client }, screen))
    await Promise.resolve()
  })
  if (settled) await settle(client)
  mounted.push(tree)
  return { tree, client }
}

export async function unmountCalendars(): Promise<void> {
  await act(() => { for (const tree of mounted.splice(0)) tree.unmount() })
}
