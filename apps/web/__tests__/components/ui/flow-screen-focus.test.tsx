import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it } from 'vitest'
import { FlowScreen } from '@/components/ui/flow-screen'

function NamePage() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Edit name</button>
      {open ? <FlowScreen label="Name" onDismiss={() => setOpen(false)}><input aria-label="Name" autoFocus /></FlowScreen> : null}
    </>
  )
}

it('gives the focus back to the control that opened the flow, also when a field of the flow took the focus first', async () => {
  render(<NamePage />)
  const opener = screen.getByRole('button', { name: 'Edit name' })
  opener.focus()
  fireEvent.click(opener)
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus())
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await waitFor(() => expect(opener).toHaveFocus())
})
