import type { SceneSpec } from '../kit'

/** Orbit on the top edge of a sheet: the scene of each sheet that names no other one. */
export const SHEET_SCENE: SceneSpec = { act: 'perch', options: { target: 'sheet', x: 0.85, size: 0.62, looks: [['sheet', 0.3, 0.2], ['sheet', 0.3, 0.7]] } }

/** A visible sheet. A closed sheet is unmounted, so `false` is not representable. */
export interface SheetProps {
  open?: true
  title?: string
  /** Centres the panel at every width, with no grabber and no drag. The default is the bottom sheet below the `sm` boundary. */
  centred?: boolean
  titleMode?: 'label' | 'typed'
  accessibleTitle?: string
  /** The description of the dialog for assistive technology, when the visible text is not the title. */
  accessibleDescription?: string
  headerAccessory?: React.ReactNode
  actions?: React.ReactNode
  /** Reduces the body's horizontal inset when fixed-size controls need more room. */
  minimumBodyWidth?: number
  /** Keeps bounded picker controls within the space left by the header and footer. */
  boundedBody?: boolean
  /** What Orbit does on the sheet. The seat `sheet` is its top edge, and the seat `room` is a free place at the top of the body. `null` draws no Orbit. */
  scene?: SceneSpec | null
  /** False when the ways of the sheet already hold the way out, so there is no X. */
  closable?: boolean
  onClose?: () => void
  /** Receives dismissal attempts while the host blocks closing. */
  onAttemptDismiss?: () => void
  children?: React.ReactNode
}
