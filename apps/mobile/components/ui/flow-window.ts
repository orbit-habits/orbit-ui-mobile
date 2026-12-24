import { createContext, useContext, type MutableRefObject } from 'react'

/** The close action of the result dialog that draws in the window. The window sends the Android back press there. */
export type FlowWindowResultClose = MutableRefObject<(() => void) | null>

const FlowWindowContext = createContext<FlowWindowResultClose | null>(null)

/** Provided by a flow that presents in its own native window. A result dialog inside it draws in that window. */
export const FlowWindowProvider = FlowWindowContext.Provider

/**
 * The window of the flow around the caller, or `null` when the caller has none. On iOS a second `Modal` presents from
 * the root controller, which is already presenting the flow's `Modal`, so UIKit refuses it and reports no completion.
 * A dialog inside the flow's window has no second presentation to refuse.
 */
export function useFlowWindow(): FlowWindowResultClose | null {
  return useContext(FlowWindowContext)
}
