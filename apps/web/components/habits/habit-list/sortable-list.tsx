'use client'

import type { ReactNode } from 'react'
import { preventDragNavigation } from '@/components/ui/detail-link'
import { DndContext, PointerSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import type { useDragAccessibility } from '@/components/ui/drag-accessibility'
import { SortableHabitItem } from './sortable-habit-item'

export interface SortableHabitListProps {
  id: string
  accessibility: ReturnType<typeof useDragAccessibility>
  items: string[]
  onDragStart: (event: DragStartEvent) => void
  onDragEnd: (event: DragEndEvent) => void
  onDragCancel: () => void
  /** Draws the list. It gets the part that makes one row draggable, or null when the list has no drag. */
  children: (Item: typeof SortableHabitItem | null) => ReactNode
}

/** The drag engine of the habit list. `habit-list.tsx` loads it only when the list shows rows that a person can drag. */
export function SortableHabitList({ id, accessibility, items, onDragStart, onDragEnd, onDragCancel, children }: Readonly<SortableHabitListProps>) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 5 } }),
  )
  return (
    <DndContext id={id} accessibility={accessibility} sensors={sensors} collisionDetection={closestCenter} onDragStart={(event) => { preventDragNavigation(event); onDragStart(event) }} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
      <SortableContext items={items} strategy={verticalListSortingStrategy}>{children(SortableHabitItem)}</SortableContext>
    </DndContext>
  )
}
