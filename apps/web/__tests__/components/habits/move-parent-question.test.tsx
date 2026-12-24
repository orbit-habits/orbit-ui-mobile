import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import { MoveParentOverlay, type MoveParentOption } from '@/components/habits/habit-list/move-parent-overlay'

const option = (overrides: Partial<MoveParentOption>): MoveParentOption => ({ id: 'option', label: 'Option', emoji: null, depth: 0, childCount: 0, disabled: false, reason: null, ...overrides })
const destinations = [option({ id: null, label: 'habits.moveParent.toRoot' }), option({ id: 'parent', label: 'Parent' }), option({ id: 'other', label: 'Other' })]

function renderOverlay(overrides: Partial<Parameters<typeof MoveParentOverlay>[0]> = {}) {
  const props: Parameters<typeof MoveParentOverlay>[0] = {
    t: (key) => key, open: true, isMoving: false, movingHabitTitle: 'Exercise', movingHabitParentId: 'parent',
    options: destinations, selectedMoveParentId: null, canSubmit: true, onClose: vi.fn(), onConfirm: vi.fn(), onSelectOption: vi.fn(), ...overrides,
  }
  render(<NextIntlClientProvider locale="en" messages={en}><MoveParentOverlay {...props} /></NextIntlClientProvider>)
  return props
}

afterEach(cleanup)

describe('web move-parent overlay as one question', () => {
  it('asks where the habit goes as the sheet title, once, with the destinations as the options', () => {
    const props = renderOverlay()
    expect(screen.getByRole('dialog')).toHaveAccessibleName('habits.moveParent.title')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('habits.moveParent.destinations')
    expect(screen.getAllByText('habits.moveParent.destinations')).toHaveLength(1)
    expect(screen.getByText('habits.moveParent.description')).toHaveClass('sr-only')
    const group = screen.getByRole('radiogroup', { name: 'habits.moveParent.destinations' })
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(3)
    fireEvent.click(screen.getByRole('radio', { name: /Other/ }))
    expect(props.onSelectOption).toHaveBeenCalledWith('other')
    expect(document.querySelector('[data-asset="orbit-mascot"]')).toBeNull()
  })

  it('keeps the current parent mark, the confirm action and the back action', () => {
    const props = renderOverlay({ selectedMoveParentId: 'other' })
    expect(screen.getByText('habits.moveParent.currentParent')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'habits.moveParent.confirm' }))
    expect(props.onConfirm).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'common.back' }))
    expect(props.onClose).toHaveBeenCalledOnce()
  })

  it('names the group of habits under the question for a bulk move', () => {
    renderOverlay({ movingHabitTitle: null, movingHabitCount: 3 })
    expect(screen.getByRole('dialog')).toHaveAccessibleName('habits.moveParent.titleMany')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('habits.moveParent.destinations')
  })

  it('keeps the retry of a failed destination read', () => {
    const props = renderOverlay({ inventoryState: 'error', onRetryInventory: vi.fn() })
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(props.onRetryInventory).toHaveBeenCalledOnce()
  })

  it('keeps the parent picker of the editor as it is', () => {
    renderOverlay({ selectionOnly: true })
    expect(screen.getByRole('dialog')).toHaveAccessibleName('habits.form.parentHabit')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('habits.moveParent.destinations')
  })
})
