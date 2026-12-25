import type { VirtualRows } from './virtual-rows'

/** Holds the engine of the long lists from the moment that a part of the app brings it. */
export const rowsEngine: { current: typeof VirtualRows | null } = { current: null }
