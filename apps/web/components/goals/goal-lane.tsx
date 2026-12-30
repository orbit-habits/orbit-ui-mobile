'use client'

import type { CSSProperties, KeyboardEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { useLocale, useTranslations } from 'next-intl'
import type { Goal } from '@orbit/shared/types/goal'
import { getProgressGoalLabelKey, goalAmounts } from '@orbit/shared/utils'
import { DetailLink } from '@/components/ui/detail-link'
import { useDeadlineWords } from './use-deadline-words'

interface GoalLaneProps {
  goal: Goal
  sweep: (goal: Goal, fill: HTMLElement | null) => void
  index: number
  total: number
  canReorder: boolean
  reorderHint: string
  onMove: (goalId: string, target: number) => void
  onOpen: () => void
}

/** A goal as a line to its flag. A press opens the goal, a drag or Alt with an arrow key moves it. */
export function GoalLane({ goal, sweep, index, total, canReorder, reorderHint, onMove, onOpen }: Readonly<GoalLaneProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const { attributes, setNodeRef, listeners, transform, isDragging } = useSortable({ id: goal.id, disabled: !canReorder, attributes: { roleDescription: t('dragAndDrop.roleDescription') } })
  const deadline = useDeadlineWords(goal)
  const labelKey = getProgressGoalLabelKey(goal)
  const abandoned = goal.status === 'Abandoned'
  const progress = t('progressScreen.goals.progress', goalAmounts(goal, locale))
  const state = t(labelKey ?? 'goals.status.active')
  const position = t('progressScreen.goals.position', { position: index + 1, total })
  const accessibilityLabel = abandoned
    ? t('progressScreen.goals.accessibleLabelWithoutProgress', { title: goal.title, state, position })
    : t('progressScreen.goals.accessibleLabel', { title: goal.title, state, progress, position })
  const named = canReorder ? `${accessibilityLabel}. ${reorderHint}` : accessibilityLabel
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    onMove(goal.id, index + (event.key === 'ArrowUp' ? -1 : 1))
  }
  const go = Math.max(0, Math.min(1, goal.progressPercentage / 100))
  return (
    <DetailLink
      href={`/progress/goals/${goal.id}`} ref={setNodeRef} {...listeners} aria-label={named} data-goal-id={goal.id} data-dragging={isDragging} data-scene="goal"
      aria-roledescription={canReorder ? attributes['aria-roledescription'] : undefined} aria-describedby={canReorder ? attributes['aria-describedby'] : undefined}
      aria-keyshortcuts={canReorder ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      style={{ translate: transform ? `${transform.x}px ${transform.y}px` : undefined, opacity: isDragging ? 0.5 : undefined }}
      onKeyDown={canReorder ? handleKeyDown : undefined} onClick={onOpen} className="k-goal text-start"
    >
      <b data-personal-text="">{goal.title}</b>
      {abandoned ? null : <span className="k-lane" data-scene="lane"><i ref={(fill) => sweep(goal, fill)} style={{ '--go': go } as CSSProperties} /><em /></span>}
      <small>{abandoned ? t(labelKey ?? 'goals.status.abandoned') : progress}<span>{abandoned ? '' : deadline}</span></small>
    </DetailLink>
  )
}
