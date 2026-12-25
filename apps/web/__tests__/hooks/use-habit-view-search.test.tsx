import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useHabitViewSearch } from '@/hooks/use-habit-view-search'

const textOf = (search: ReturnType<typeof useHabitViewSearch>) => search.field.store.getState().text

afterEach(() => vi.useRealTimers())

it.each(['all', 'general'])('searches the %s view and clears when its scope changes', (view) => {
  vi.useFakeTimers()
  const { result, rerender } = renderHook(({ scope }) => useHabitViewSearch(scope), { initialProps: { scope: `account:${view}` } })
  act(() => result.current.changeText('  child  '))
  expect(textOf(result.current)).toBe('  child  ')
  expect(result.current.query).toBe('')
  act(() => { vi.advanceTimersByTime(300) })
  expect(result.current.query).toBe('child')
  rerender({ scope: 'replacement:today' })
  expect(result.current.query).toBe('')
  expect(textOf(result.current)).toBe('')
  act(() => { vi.advanceTimersByTime(300) })
  expect(result.current.query).toBe('')
})

it('clears the search without allowing a pending debounce to restore it', () => {
  vi.useFakeTimers()
  const { result } = renderHook(() => useHabitViewSearch('all'))
  act(() => result.current.changeText('walk'))
  act(() => result.current.clear())
  act(() => { vi.advanceTimersByTime(300) })
  expect(textOf(result.current)).toBe('')
  expect(result.current.query).toBe('')
})

it('does not render the page for each letter, only when the filter starts and when its query is ready', () => {
  vi.useFakeTimers()
  let renders = 0
  const { result } = renderHook(() => { renders++; return useHabitViewSearch('all') })
  act(() => result.current.changeText('v'))
  const started = renders
  act(() => result.current.changeText('vi'))
  act(() => result.current.changeText('vit'))
  expect(renders).toBe(started)
  act(() => { vi.advanceTimersByTime(300) })
  expect(result.current.query).toBe('vit')
  expect(renders).toBe(started + 1)
})
