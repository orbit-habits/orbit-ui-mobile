export interface OnboardingHoldState {
  held: boolean
  setHeld: (held: boolean) => void
}

/** A page that must stay in front (the clean page after Start over) holds the first start back until the person leaves it. */
export function createOnboardingHoldState(set: (state: Partial<OnboardingHoldState>) => void): OnboardingHoldState {
  return { held: false, setHeld: (held) => set({ held }) }
}
