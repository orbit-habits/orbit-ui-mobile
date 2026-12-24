/**
 * The semantic z-index scale (DESIGN.md, Stacking): overlays stack on a named tier, never a
 * hand-picked number. Values spaced by 100 so they sit far above local stacking.
 */
export const zLayers = {
  sticky: 1100,
  scene: 1150,
  dropdown: 1160,
  modalBackdrop: 1200,
  modal: 1300,
  celebration: 1500,
  toast: 1600,
  tooltip: 1700,
} as const

export type ZLayer = keyof typeof zLayers
