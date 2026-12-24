import { expectSmallSheetActions, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { sheetTestControls } from '../../support/sheet-double'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/components/ui/sheet', async () => await import('../../support/sheet-double'))

afterEach(() => sheetTestControls.defer(false))

describe('ConfirmSheet controlled close', () => {
  it.each([false, true])('uses one small intrinsic Confirm action and no Cancel, the sheet closes with its X, with inlineActions=%s', (inlineActions) => {
    render(<ConfirmSheet open inlineActions={inlineActions} title="Delete habit" message="Permanent action" confirmLabel="Delete habit" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(sheetSlotButtons('sheet-actions')).toEqual(['Delete habit'])
    expectSmallSheetActions()
    expect(screen.queryByRole('button', { name: 'common.cancel' })).toBeNull()
  })
  it.each([[undefined, 'common.notNow'], ['Agora não', 'Agora não']])('puts the confirm answer first and the dismiss answer as quiet words after it in the question form with cancelLabel=%s', (cancelLabel, first) => {
    render(<ConfirmSheet open quickOptions title="Log habit" message="" cancelLabel={cancelLabel} confirmLabel="Log habit" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(sheetSlotButtons('sheet-actions')).toEqual(['Log habit', first])
    expectSmallSheetActions()
  })
  it('draws no Orbit inside a destructive confirmation', () => {
    render(<ConfirmSheet open title="Delete habit" message="Permanent action" confirmLabel="Delete habit" onCancel={vi.fn()} onConfirm={vi.fn()} />)
    expect(screen.getByTestId('sheet').querySelector('[data-asset="orbit-mascot"]')).toBeNull()
  })

  it('finishes sheet dismissal before unmounting when open becomes false', () => {
    sheetTestControls.defer(true)
    const props = {
      title: 'Delete habit', message: 'Permanent action', confirmLabel: 'Delete',
      onCancel: vi.fn(), onConfirm: vi.fn(),
    }
    const { rerender } = render(<ConfirmSheet open {...props} />)

    rerender(<ConfirmSheet open={false} {...props} />)

    expect(sheetTestControls.isDismissPending).toBe(true)
    expect(screen.getByTestId('sheet')).toBeInTheDocument()
    act(() => sheetTestControls.completeDismissal())
    expect(screen.queryByTestId('sheet')).not.toBeInTheDocument()
    expect(props.onConfirm).not.toHaveBeenCalled()

    rerender(<ConfirmSheet open {...props} />)
    expect(screen.getByTestId('sheet')).toBeInTheDocument()
  })

  it('ignores exit actions and reopens the revised confirmation after dismissal', () => {
    sheetTestControls.defer(true)
    const onOldConfirm = vi.fn()
    const onNewConfirm = vi.fn()
    const props = {
      message: 'Permanent action', confirmLabel: 'Delete', destructive: true,
      onCancel: vi.fn(),
    }
    const { rerender } = render(<ConfirmSheet open title="Old preview" onConfirm={onOldConfirm} {...props} />)

    rerender(<ConfirmSheet open={false} title="New preview" onConfirm={onNewConfirm} {...props} />)
    rerender(<ConfirmSheet open title="New preview" onConfirm={onNewConfirm} {...props} />)
    fireEvent.click(screen.getByText('Delete'))
    act(() => sheetTestControls.completeDismissal())

    expect(onOldConfirm).not.toHaveBeenCalled()
    expect(onNewConfirm).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'New preview' })).toBeInTheDocument()

    rerender(<ConfirmSheet open={false} title="New preview" onConfirm={onNewConfirm} {...props} />)
    rerender(<ConfirmSheet open title="New preview" onConfirm={onNewConfirm} {...props} />)
    fireEvent.click(screen.getByText('close-overlay'))
    act(() => sheetTestControls.completeDismissal())
    expect(screen.getByRole('dialog', { name: 'New preview' })).toBeInTheDocument()
    expect(props.onCancel).not.toHaveBeenCalled()
  })
})
