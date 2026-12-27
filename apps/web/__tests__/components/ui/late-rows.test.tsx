import { Suspense } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { LateRows, useEarlyRows } from '@/components/ui/late-rows'
import { rowsEngine } from '@/components/ui/rows-engine'

const rows = [{ key: 'water' }, { key: 'walk' }]
const list = <Suspense fallback="loading"><LateRows rows={rows} estimate={() => 40} renderRow={({ key }) => <p>{key}</p>} /></Suspense>

it('draws the rows in the first render when the engine is there', () => {
  render(list)
  expect(screen.getByText('water')).toBeInTheDocument()
  expect(screen.queryByText('loading')).not.toBeInTheDocument()
})

it('asks for no engine while the list is empty', () => {
  const engine = rowsEngine.current
  rowsEngine.current = null
  try {
    const { container } = render(<Suspense fallback="loading"><LateRows rows={[]} estimate={() => 40} renderRow={() => null} /></Suspense>)
    expect(container).toBeEmptyDOMElement()
  } finally {
    rowsEngine.current = engine
  }
})

it('draws the same empty list on a server that holds the engine and in a browser that does not', () => {
  const empty = <Suspense fallback="loading"><LateRows rows={[]} estimate={() => 40} renderRow={() => null} /></Suspense>
  const { container } = render(empty)
  expect(container).toBeEmptyDOMElement()
  expect(renderToString(empty)).not.toContain('data-virtual-rows')
})

it('keeps the list in place when its last row leaves', () => {
  const view = render(list)
  view.rerender(<Suspense fallback="loading"><LateRows rows={[]} estimate={() => 40} renderRow={() => null} /></Suspense>)
  expect(view.container.querySelector('[data-virtual-rows]')).toBeInTheDocument()
})

it('shows the waiting view and then the rows when a list opens before the engine', async () => {
  const engine = rowsEngine.current
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  rowsEngine.current = null
  try {
    await act(async () => { render(list) })
    expect(await screen.findByText('walk')).toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
    rowsEngine.current = engine
  }
})

it('draws the rows in the first render after the first input preloads the engine', async () => {
  function EarlyShell() {
    useEarlyRows()
    return null
  }
  const engine = rowsEngine.current
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  rowsEngine.current = null
  try {
    render(<EarlyShell />)
    fireEvent.pointerDown(window)
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    })
    render(list)
    expect(screen.getByText('water')).toBeInTheDocument()
    expect(screen.queryByText('loading')).not.toBeInTheDocument()
    expect(error).not.toHaveBeenCalled()
  } finally {
    error.mockRestore()
    rowsEngine.current = engine
  }
})
