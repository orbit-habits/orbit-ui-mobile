import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PromptMoment } from '@/components/pro/prompt-moment'

vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
afterEach(() => vi.clearAllMocks())

function Page() {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" onClick={() => setOpen(true)}>opener</button>
    {open ? <PromptMoment title="A question" sentence="One sentence." primaryLabel="Yes" onPrimary={() => {}} secondaryLabel="No" onSecondary={() => setOpen(false)} onClose={() => setOpen(false)} /> : null}
  </>
}

describe('PromptMoment', () => {
  it('takes the focus, keeps Tab inside, and gives the focus back on Escape', async () => {
    render(<Page />)
    const opener = screen.getByRole('button', { name: 'opener' })
    opener.focus()
    fireEvent.click(opener)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Yes' })).toHaveFocus())
    screen.getByRole('button', { name: 'No' }).focus()
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' })
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
    expect(screen.getByRole('button', { name: 'No' })).not.toHaveFocus()
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })
})
