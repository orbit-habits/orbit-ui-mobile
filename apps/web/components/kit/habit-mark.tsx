import type { HabitMarkProps } from '@orbit/shared/contracts/kit'
import { habitInitial } from '@orbit/shared/utils'

type HabitMarkSize = 'row' | 'small' | 'ring' | 'place'

/** The mark of a habit on every screen: its emoji, or the first letter of its name in a quiet circle. A name with no letter shows a small point in the circle. */
export function HabitMark({ emoji, title, size = 'row', decorative = false }: Readonly<HabitMarkProps & { size?: HabitMarkSize; decorative?: boolean }>) {
  const mark = emoji || habitInitial(title)
  return <span className="k-mark" data-size={size} data-letter={emoji ? undefined : ''} data-mark-glyph={decorative && mark ? mark : undefined} aria-hidden="true">{decorative ? null : mark}</span>
}
