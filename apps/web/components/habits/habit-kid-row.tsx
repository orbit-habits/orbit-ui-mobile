'use client'

import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { HabitCheck } from '@/components/kit/habit-check'
import { HabitMark } from '@/components/kit/habit-mark'
import { PersonalText } from '@/components/ui/personal-text'

/** One sub-habit on the page of its parent: the mark, the name and the round check. A tap on the name opens the sub-habit. */
export function HabitKidRow({ habit, done, disabled, meta, onOpen, onToggle }: Readonly<{ habit: NormalizedHabit; done: boolean; disabled: boolean; meta: string; onOpen: () => void; onToggle: () => void }>) {
  return (
    <div data-testid="detail-child-row" className={`k-row${done ? ' k-done' : ''}`}>
      <button type="button" className="k-open text-start" onClick={onOpen}>
        <HabitMark emoji={habit.emoji} title={habit.title} />
        <span className="k-txt"><b><PersonalText>{habit.title}</PersonalText></b>{meta ? <small>{meta}</small> : null}</span>
      </button>
      <HabitCheck checked={done} label={habit.title} disabled={disabled} onPress={onToggle} />
    </div>
  )
}
