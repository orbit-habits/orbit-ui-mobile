import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { expect, it } from 'vitest'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useUIStore } from '@/stores/ui-store'

it('resets the state of a mounted screen on each Hoje tap and renders nothing with nothing to reset', () => {
  let renders = 0
  const screen = renderHook(() => {
    renders += 1
    const [open, setOpen] = useState(false)
    useResetOnTodayReset(() => setOpen(false))
    return { open, setOpen }
  })
  const state = screen.result
  for (let tap = 0; tap < 2; tap += 1) {
    act(() => { state.current.setOpen(true) })
    act(() => { useUIStore.getState().resetToday() })
    expect(state.current.open).toBe(false)
  }
  act(() => { useUIStore.getState().resetToday() })
  const settled = renders
  act(() => { useUIStore.getState().resetToday() })
  expect(renders).toBe(settled)
  screen.unmount()
})
