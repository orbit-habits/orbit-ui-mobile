import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useDeclarePageComposerSlot, usePageComposerSlot, type PageComposerSlot } from '@/stores/page-composer-slot'

afterEach(cleanup)

function Declare({ slot }: Readonly<{ slot: PageComposerSlot }>) {
  useDeclarePageComposerSlot(slot)
  return null
}

describe('the place of the message field of the page of one habit', () => {
  it('stays in the shell until a page says otherwise', () => {
    expect(usePageComposerSlot.getState().slot).toBe('shell')
  })

  it('leaves the shell for a page with no habit, and comes back when the page leaves', () => {
    const view = render(<Declare slot="none" />)
    expect(usePageComposerSlot.getState().slot).toBe('none')
    act(() => view.rerender(<Declare slot="page" />))
    expect(usePageComposerSlot.getState().slot).toBe('page')
    view.unmount()
    expect(usePageComposerSlot.getState().slot).toBe('shell')
  })
})
