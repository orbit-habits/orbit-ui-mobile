import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MomentOverlay } from '@/components/ui/moment-overlay'

function overlay(names: readonly string[], onClose: () => void) {
  return <MomentOverlay label="Move" onClose={onClose}>{names.map((name) => <button key={name} type="button">{name}</button>)}</MomentOverlay>
}

describe('the overlay that covers the window', () => {
  it('holds the focus when the focused control leaves, so Escape and Tab stay in it', () => {
    const onClose = vi.fn()
    const view = render(overlay(['Back', 'Retry'], onClose))
    screen.getByRole('button', { name: 'Retry' }).focus()
    view.rerender(overlay(['Back', 'Continue'], onClose))
    expect(screen.getByRole('dialog', { name: 'Move' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true })
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('leaves the focus on a control that stays', () => {
    const view = render(overlay(['Back', 'Retry'], vi.fn()))
    screen.getByRole('button', { name: 'Retry' }).focus()
    view.rerender(overlay(['Back', 'Retry', 'Continue'], vi.fn()))
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveFocus()
  })
})
