import { afterEach, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { focusComposerInput } from '@/lib/focus-composer'

afterEach(cleanup)

it('focuses the conversation composer input and skips a preceding shell composer or disabled input', () => {
  const { rerender } = render(<>
    <div data-shell-background="" inert><div data-shell-pinned-slot="" hidden><fieldset data-composer-root=""><textarea data-composer-input="" aria-label="Shell" /></fieldset></div></div>
    <div data-shell-conversation="overlay"><fieldset data-composer-root=""><textarea data-composer-input="" aria-label="Conversation" /></fieldset></div>
  </>)
  focusComposerInput()
  expect(screen.getByLabelText('Conversation')).toHaveFocus()
  rerender(<div data-shell-conversation="overlay"><fieldset data-composer-root=""><textarea data-composer-input="" disabled aria-label="Disabled" /></fieldset></div>)
  document.body.focus()
  focusComposerInput()
  expect(document.body).toHaveFocus()
})
