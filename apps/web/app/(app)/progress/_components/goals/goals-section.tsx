'use client'

import { useEffect, useState } from 'react'
import { preventDragNavigation } from '@/components/ui/detail-link'
import { DndContext, closestCenter } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useTranslations } from 'next-intl'
import type { Goal } from '@orbit/shared/types/goal'
import { buildGoalMovePositions, filterProgressGoals, type ProgressGoalFilter } from '@orbit/shared/utils'
import { GoalLane } from '@/components/goals/goal-lane'
import { useDragAccessibility } from '@/components/ui/drag-accessibility'
import { PillButton } from '@/components/ui/pill-button'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { goalLaneHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'
import { Answers } from '@/components/kit/answers'
import { Caption, ErrorText } from '@/components/kit/words'
import { useViewportMatch } from '@/hooks/use-viewport-match'
import { useGoalSeenProgress } from '@/hooks/use-goal-seen-progress'
import { useReorderGoals } from '@/hooks/use-goals'
import { useGoalDrag } from '../use-goal-drag'

interface GoalsSectionProps {
  goals: readonly Goal[]
  filter: ProgressGoalFilter
  setFilter: (filter: ProgressGoalFilter) => void
  onOpenGoal: (goalId: string) => void
}

// WHY: the list remounts when the goal page goes back, so the goal that opened is kept for the session to give focus back. https://github.com/orbit-habits/orbit-tickets/issues/480
const OPENED_GOAL_KEY = 'orbit-goal-opened'

const laneHeight = ({ goal, index }: { goal: Goal; index: number }, room: RowRoom) => goalLaneHeight({ title: goal.title, index, abandoned: goal.status === 'Abandoned' }, room)

function useReorderAnnouncements() {
  // WHY: Repeated text must move between mounted regions so assistive technology sees a DOM change. https://github.com/orbit-habits/orbit-tickets/issues/480
  const [announcements, setAnnouncements] = useState<readonly [string, string]>(['', ''])
  const announce = (message: string) => { setAnnouncements(([first]) => first === '' ? [message, ''] : ['', message]) }
  return { announcements, announce }
}

/** The goals as lines to their flags, in the order that the person set by hand. */
export function GoalsSection({ goals, onOpenGoal, filter, setFilter }: Readonly<GoalsSectionProps>) {
  const t = useTranslations()
  const mouse = useViewportMatch('(pointer: fine)')
  const reorderHint = mouse ? t('goals.dragToReorder') : t('goals.reorderHint')
  const dragAccessibility = useDragAccessibility(t, (id) => goals.find((goal) => goal.id === id)?.title, t('dragAndDrop.goalInstructions'))
  const reorder = useReorderGoals()
  const sweep = useGoalSeenProgress(goals)
  const { announcements, announce } = useReorderAnnouncements()
  const filtered = filterProgressGoals(goals, filter)
  const canReorder = (filter === 'all' || filter === 'active') && !reorder.isPending
  const drag = useGoalDrag(goals, canReorder, reorder.mutate)
  const [opened] = useState(() => typeof window === 'undefined' ? null : sessionStorage.getItem(OPENED_GOAL_KEY))
  useEffect(() => {
    if (!opened) return
    sessionStorage.removeItem(OPENED_GOAL_KEY)
    document.querySelector<HTMLElement>(`[data-goal-id="${CSS.escape(opened)}"]`)?.focus()
  }, [opened])
  const open = (goalId: string) => { sessionStorage.setItem(OPENED_GOAL_KEY, goalId); onOpenGoal(goalId) }
  const move = (goalId: string, target: number) => {
    const currentIndex = filtered.findIndex((item) => item.id === goalId)
    const goal = filtered[currentIndex]
    if (!goal) return
    const neighbour = filtered[target]
    const positions = neighbour ? buildGoalMovePositions(goals, goalId, goals.findIndex((item) => item.id === neighbour.id)) : null
    if (!positions) { announce(t('progressScreen.goals.reorderBoundary', { title: goal.title, position: currentIndex + 1, total: filtered.length })); return }
    reorder.mutate(positions, { onSuccess: () => announce(t('progressScreen.goals.reorderMoved', { title: goal.title, position: target + 1, total: filtered.length })) })
  }
  const ids = filtered.map((goal) => goal.id)
  const rows = filtered.map((goal, index) => ({ key: goal.id, goal, index }))
  const renderLane = ({ goal, index }: (typeof rows)[number]) => <GoalLane goal={goal} sweep={sweep} index={index} total={filtered.length} canReorder={canReorder} reorderHint={mouse ? reorderHint : t('progressScreen.goals.reorderHint')} onMove={move} onOpen={() => open(goal.id)} />
  return (
    <section aria-label={t('progressScreen.sections.goals')}>
      <div className="pt-4"><Answers oneLine label={t('progressScreen.goals.views')} value={filter} onChange={setFilter} options={[{ value: 'active', label: t('progressScreen.goals.active') }, { value: 'all', label: t('progressScreen.goals.all') }, { value: 'completed', label: t('progressScreen.goals.completed') }, { value: 'abandoned', label: t('progressScreen.goals.abandoned') }]} /></div>
      <div className="k-s28" />
      {filtered.length === 0
        ? <div data-goals-empty className="flex flex-col items-start gap-3"><p className="k-lead">{t('progressScreen.goals.filterEmpty')}</p><PillButton variant="ghost" onClick={() => setFilter('all')}>{t('progressScreen.goals.clearFilter')}</PillButton></div>
        : (
          <DndContext accessibility={dragAccessibility} sensors={drag.sensors} onDragStart={(event) => { preventDragNavigation(event); drag.onDragStart(event) }} onDragCancel={drag.onDragCancel} onDragEnd={drag.onDragEnd} collisionDetection={closestCenter}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <div className="k-goals">
                <VirtualRows still={drag.activeId !== null} rows={rows} estimate={laneHeight} renderRow={renderLane} keepKey={drag.activeId ?? opened} />
              </div>
            </SortableContext>
          </DndContext>
        )}
      {canReorder && filtered.length > 1 ? <><div className="k-s28" /><Caption>{reorderHint}</Caption></> : null}
      {announcements.map((message, index) => <p key={index} role="status" aria-live="polite" aria-atomic="true" data-testid="goal-reorder-status" className="sr-only">{message}</p>)}
      {reorder.isError ? <ErrorText>{t('progressScreen.goals.reorderError')}</ErrorText> : null}
    </section>
  )
}
