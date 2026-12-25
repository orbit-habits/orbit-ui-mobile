import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { HeldList } from '@/components/habits/habit-list'

it('keeps the rows on the screen and builds nothing while another list waits', () => {
  const build = vi.fn((name: string) => <p>{name}</p>)
  const { rerender } = render(<HeldList waiting={false} render={() => build('Today')} />)
  build.mockClear()
  rerender(<HeldList waiting render={() => build('All')} />)
  expect(build).not.toHaveBeenCalled()
  expect(screen.getByText('Today')).toBeInTheDocument()
  rerender(<HeldList waiting={false} render={() => build('All')} />)
  expect(screen.getByText('All')).toBeInTheDocument()
  expect(screen.queryByText('Today')).toBeNull()
})

it('shows a change of the same list at once', () => {
  function Rows() {
    const [picked, setPicked] = useState(false)
    return <HeldList waiting={false} render={() => <button type="button" aria-pressed={picked} onClick={() => setPicked(true)}>Read</button>} />
  }
  render(<Rows />)
  fireEvent.click(screen.getByRole('button', { name: 'Read' }))
  expect(screen.getByRole('button', { name: 'Read' })).toHaveAttribute('aria-pressed', 'true')
})
