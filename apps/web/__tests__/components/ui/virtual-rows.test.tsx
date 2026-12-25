import { Profiler } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { installLayoutStep } from '@/__tests__/support/layout-step'

const layout = installLayoutStep()

const rowsOf = (count: number) => Array.from({ length: count }, (_, index) => ({ key: `row-${index}`, name: `Row ${index}` }))
const height = () => 56

it.each([1_000, 100_000])('mounts as many rows for %s things as for one screen, and draws none of them again when the parent renders', (count) => {
  const rows = rowsOf(count)
  const renderRow = vi.fn((row: (typeof rows)[number]) => <button type="button">{row.name}</button>)
  const view = render(<VirtualRows rows={rows} estimate={height} renderRow={renderRow} />)
  const mounted = screen.getAllByRole('button').length
  expect(mounted).toBeLessThan(40)
  renderRow.mockClear()
  view.rerender(<VirtualRows rows={rows} estimate={height} renderRow={renderRow} />)
  expect(renderRow).not.toHaveBeenCalled()
})

it('mounts the whole of a short list, a kept row of a long one, and the last row when End asks for it', async () => {
  const renderRow = (row: { name: string }) => <button type="button">{row.name}</button>
  const view = render(<VirtualRows rows={rowsOf(40)} estimate={height} renderRow={renderRow} />)
  await waitFor(() => expect(screen.getAllByRole('button')).toHaveLength(40))
  view.rerender(<VirtualRows rows={rowsOf(500)} estimate={height} renderRow={renderRow} keepKey="row-300" edgeControl="button" />)
  expect(screen.getByRole('button', { name: 'Row 300' })).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('button', { name: 'Row 0' }), { key: 'End' })
  expect(screen.getByRole('button', { name: 'Row 499' })).toHaveFocus()
})

it('asks for more only when the last rows are near the screen, and again when more rows come', () => {
  const renderRow = (row: { name: string }) => <button type="button">{row.name}</button>
  const onNearEnd = vi.fn()
  const scroller = (count: number) => <div style={{ overflowY: 'auto' }}><VirtualRows rows={rowsOf(count)} estimate={height} renderRow={renderRow} onNearEnd={onNearEnd} /></div>
  const view = render(scroller(500))
  layout()
  expect(onNearEnd).not.toHaveBeenCalled()
  view.rerender(scroller(10))
  layout()
  expect(onNearEnd).toHaveBeenCalledOnce()
  view.rerender(scroller(12))
  layout()
  expect(onNearEnd).toHaveBeenCalledTimes(2)
})

it('reads no size and no computed style while its rows mount, so that the browser lays the page out once', () => {
  const rows = rowsOf(500)
  const read = vi.spyOn(Element.prototype, 'getBoundingClientRect')
  const style = vi.spyOn(window, 'getComputedStyle')
  render(<div style={{ overflowY: 'auto' }}><VirtualRows rows={rows} estimate={height} renderRow={(row) => <span>{row.name}</span>} /></div>)
  expect(read).not.toHaveBeenCalled()
  expect(style).not.toHaveBeenCalled()
  layout()
  expect(style).toHaveBeenCalled()
})

it('draws the rows of the screen in the first picture of a long list, and the rows round them after it', async () => {
  const renderRow = (row: { name: string }) => <button type="button">{row.name}</button>
  render(<VirtualRows rows={rowsOf(500)} estimate={height} renderRow={renderRow} />)
  const first = screen.getAllByRole('button').length
  expect(first).toBeLessThanOrEqual(Math.ceil(800 / height()) + 2)
  await waitFor(() => expect(screen.getAllByRole('button').length).toBeGreaterThanOrEqual(first + 7))
})

it('fills a short list that is taller than the screen in steps of at most 8 rows a side', async () => {
  const counts: number[] = []
  const renderRow = (row: { name: string }) => <button type="button">{row.name}</button>
  const count = () => { counts.push(document.querySelectorAll('[data-row-key]').length) }
  render(<Profiler id="rows" onRender={count}><VirtualRows rows={rowsOf(39)} estimate={height} renderRow={renderRow} /></Profiler>)
  expect(screen.getAllByRole('button').length).toBeLessThanOrEqual(Math.ceil(800 / height()) + 2)
  await waitFor(() => expect(screen.getAllByRole('button')).toHaveLength(39))
  expect(Math.max(...counts.slice(1).map((now, index) => now - counts[index]!))).toBeLessThanOrEqual(16)
})
