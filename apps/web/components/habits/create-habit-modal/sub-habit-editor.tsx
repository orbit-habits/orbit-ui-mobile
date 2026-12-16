'use client'

import { IconButton } from '@/components/ui/icon-button'

import { Trash2, Plus } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { MAX_HABIT_TITLE_LENGTH, MAX_SUB_HABITS } from '@orbit/shared/validation'
import { Proposed } from '@/components/ui/proposed'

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

  return (
    <div className="flex flex-col gap-2 pt-1">
      {subHabits.length > 0 && (
        <div className="flex flex-col gap-2">
          {subHabits.map((entry, index) => (
            <Proposed key={entry.id} keepMounted proposed={index >= subHabits.length - proposedItemCount} scope="row" label={t('habits.detail.proposed')}>
              <div
                data-focus-perimeter=""
                className="orbit-field-hover flex items-center rounded-[14px] bg-[var(--bg-field)] shadow-[inset_0_0_0_1px_var(--border-control)] has-[input:focus-visible]:shadow-[inset_0_0_0_2px_var(--primary)] forced-colors:border-2 forced-colors:border-[CanvasText] forced-colors:has-[input:focus-visible]:border-[Highlight]"
                style={{ minHeight: 54, gap: 8, padding: "var(--orbit-space-0) var(--orbit-space-8) var(--orbit-space-0) var(--orbit-space-16)" }}
              >
                <span className="w-4 shrink-0 text-right font-mono text-xs tabular-nums text-[var(--fg-3)]" aria-hidden="true">{index + 1}</span>
                {/* eslint-disable-next-line local/require-focus-replacement -- WHY: the parent draws the input focus perimeter with an inset shadow and a Highlight border in forced colors. */}
                <input value={entry.value} type="text" maxLength={MAX_HABIT_TITLE_LENGTH} aria-label={task ? t('habits.form.subTaskInputLabel', { index: index + 1 }) : t('habits.form.subHabitInputLabel', { index: index + 1 })} placeholder={task ? t('habits.form.subTaskPlaceholder') : t('habits.form.subHabitPlaceholder')} className="flex-1 min-w-0 bg-transparent text-[14px] text-[var(--fg-1)] placeholder:text-[var(--fg-3)] border-0 focus-visible:outline-none" onChange={(e) => onUpdateSubHabit(entry.id, e.target.value)} />
                <button type="button" aria-label={task ? t('habits.form.removeSubTask') : t('habits.form.removeSubHabit')} className="habit-control-motion press-hit-layer group/remove shrink-0 grid size-[var(--touch-min)] place-items-center rounded-full text-[var(--fg-3)] motion-safe:active:scale-[0.96]" onClick={() => onRemoveSubHabit(entry.id)}>
                  <Trash2 size={16} strokeWidth={2} aria-hidden="true" className="transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] group-hover/remove:text-[var(--status-bad)]" />
                </button>
              </div>
            </Proposed>
          ))}
        </div>
      )}
      <IconButton label={task ? t('habits.form.addSubTask') : t('habits.form.addSubHabit')} disabled={subHabits.length >= MAX_SUB_HABITS} onClick={onAddSubHabit}><Plus size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
    </div>
  )
}
