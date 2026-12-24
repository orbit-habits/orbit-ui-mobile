import { useLayoutEffect } from 'react'
import { create } from 'zustand'

/** Where the message field of the page of one habit or one goal stands: `shell` is the field pinned at the bottom of the window, `page` is the field that the page draws itself at the end of its rows (a window of 1024 and wider), `none` is a page with nothing to talk about. */
export type PageComposerSlot = 'shell' | 'page' | 'none'

export const usePageComposerSlot = create<{ slot: PageComposerSlot; setSlot: (slot: PageComposerSlot) => void }>((set) => ({ slot: 'shell', setSlot: (slot) => set({ slot }) }))

/** A page of one habit or one goal states where its message field stands, and the field goes back to the shell when the page leaves. */
export function useDeclarePageComposerSlot(slot: PageComposerSlot) {
  const setSlot = usePageComposerSlot((state) => state.setSlot)
  useLayoutEffect(() => {
    setSlot(slot)
    return () => setSlot('shell')
  }, [slot, setSlot])
}
