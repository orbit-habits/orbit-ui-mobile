'use client'

import { useState } from 'react'
import { IconButton } from '@/components/ui/icon-button'
import { Input } from '@/components/ui/input'
import { AddLine } from '@/components/kit/add-line'
import { X } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { MAX_HABIT_TITLE_LENGTH, MAX_SUB_HABITS } from '@orbit/shared/validation'

export interface SubHabitEntry {
  id: string
  value: string
}

interface SubHabitEditorProps {
  task?: boolean
  subHabits: SubHabitEntry[]
  proposedItemCount?: number
  onUpdateSubHabit: (id: string, value: string) => void
  onRemoveSubHabit: (id: string) => void
  onAddSubHabit: () => void
}

export function SubHabitEditor({
  task = false,
  subHabits,
  proposedItemCount = 0,
  onUpdateSubHabit,
  onRemoveSubHabit,
  onAddSubHabit,
}: Readonly<SubHabitEditorProps>) {
  const t = useTranslations()
  const [focusRequest, setFocusRequest] = useState(0)
  const requestAdd = () => {
    if (subHabits.length >= MAX_SUB_HABITS) return
    setFocusRequest((current) => current + 1)
    onAddSubHabit()
  }

  const addLabel = task ? t('habits.form.addSubTask') : t('habits.form.addSubHabit')
  return (
    <div className="flex flex-col gap-1 pt-1">
      {subHabits.map((entry, index) => (
        <Input key={entry.id} hideLabel name={`subHabit-${index}`} autoComplete="off" maxLength={MAX_HABIT_TITLE_LENGTH} value={entry.value}
          focusRequest={index === subHabits.length - 1 ? focusRequest : undefined}
          label={task ? t('habits.form.subTaskInputLabel', { index: index + 1 }) : t('habits.form.subHabitInputLabel', { index: index + 1 })}
          placeholder={task ? t('habits.form.subTaskPlaceholder') : t('habits.form.subHabitPlaceholder')}
          proposed={index >= subHabits.length - proposedItemCount ? { label: t('habits.detail.proposed') } : undefined}
          onChange={(value) => onUpdateSubHabit(entry.id, value)}
          onSubmit={() => { if (entry.value.trim().length > 0) requestAdd() }}
          trailing={<IconButton label={task ? t('habits.form.removeSubTask') : t('habits.form.removeSubHabit')} onClick={() => onRemoveSubHabit(entry.id)}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>} />
      ))}
      <AddLine label={addLabel} disabled={subHabits.length >= MAX_SUB_HABITS} onAdd={requestAdd} />
    </div>
  )
}
