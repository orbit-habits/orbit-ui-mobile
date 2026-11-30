import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Chip } from '@/components/ui/chip'

describe('Chip (web)', () => {
  it('renders a disabled chip as a disabled button that ignores a click', () => {
    const onClick = vi.fn()
    render(<Chip disabled onClick={onClick} ariaLabel="When, Today, Locked">Today</Chip>)
    const chip = screen.getByRole('button', { name: 'When, Today, Locked' })
    expect(chip).toBeDisabled()
    fireEvent.click(chip)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('renders a chip with no press as read-only text, not as a button', () => {
    const { unmount } = render(<Chip ariaLabel="Track, Weekly">Weekly</Chip>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Track, Weekly')).toHaveClass('sr-only')
    expect(screen.getByText('Weekly')).toHaveAttribute('aria-hidden', 'true')
    unmount()
    render(<Chip>Weekly</Chip>)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Weekly')).not.toHaveAttribute('aria-hidden')
  })

  it('keeps a whole chip label free of the nowrap clip', () => {
    const { rerender } = render(<Chip onClick={vi.fn()}>One time task</Chip>)
    expect(screen.getByRole('button')).not.toHaveClass('whitespace-normal')
    rerender(<Chip whole onClick={vi.fn()}>One time task</Chip>)
    expect(screen.getByRole('button')).toHaveClass('whitespace-normal')
  })
})
