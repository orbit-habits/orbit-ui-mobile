import type { NormalizedHabit } from '@orbit/shared/types/habit'

interface HabitRowLeadingProps {
  emoji: NormalizedHabit['emoji']
  emojiSize: number
  wellSize: number
}

export function HabitRowLeading({
  emoji,
  emojiSize,
  wellSize,
}: Readonly<HabitRowLeadingProps>) {
  if (!emoji) return null
  return (
    <span className="flex w-6 shrink-0 items-center" aria-hidden="true">
      <span
        aria-hidden="true"
        className="shrink-0 inline-flex items-center justify-center"
        style={{
          width: wellSize,
          height: wellSize,
          fontSize: emojiSize,
          lineHeight: 1,
        }}
      >
        {emoji}
      </span>
    </span>
  )
}
