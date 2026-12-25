import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { VirtualRows } from '@/components/ui/virtual-rows'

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

it('mounts the whole of a short list, a kept row of a long one, and the last row when End asks for it', () => {
  const renderRow = (row: { name: string }) => <button type="button">{row.name}</button>
  const view = render(<VirtualRows rows={rowsOf(40)} estimate={height} renderRow={renderRow} />)
  expect(screen.getAllByRole('button')).toHaveLength(40)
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
  expect(onNearEnd).not.toHaveBeenCalled()
  view.rerender(scroller(10))
  expect(onNearEnd).toHaveBeenCalledOnce()
  view.rerender(scroller(12))
  expect(onNearEnd).toHaveBeenCalledTimes(2)
})
