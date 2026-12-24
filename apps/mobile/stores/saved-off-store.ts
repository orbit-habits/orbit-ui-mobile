import { create } from 'zustand'

interface SavedOffState {
  visible: boolean
  shownThisStretch: boolean
  saved: () => boolean
  close: () => void
  reconnected: () => void
}

export const useSavedOffStore = create<SavedOffState>((set, get) => ({
  visible: false,
  shownThisStretch: false,
  saved: () => {
    if (get().shownThisStretch) return false
    set({ visible: true, shownThisStretch: true })
    return true
  },
  close: () => set({ visible: false }),
  reconnected: () => set({ shownThisStretch: false }),
}))
