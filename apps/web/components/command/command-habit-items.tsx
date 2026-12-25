'use client'

import { useLocale, useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSearchHabitStatus, type CommandHabitEntry } from '@orbit/shared/utils'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitMatchLine } from '@/components/search/habit-match-line'
import { SearchHabitStatusLine } from '@/components/search/search-habit-status'
import { CommandRow } from './command-row'

export function commandHabitValue({ habit, parentTitle }: CommandHabitEntry): string {
  return parentTitle ? `${parentTitle} ${habit.title} ${habit.id}` : `${habit.title} ${habit.id}`
}

interface CommandHabitItemsProps {
  disclose: boolean
  disabled?: boolean
  query?: string
  entries: readonly CommandHabitEntry[]
  today: string
  onSelectHabit: (habit: NormalizedHabit) => void
}

/** Renders the habit rows shared by the search/jump, log, and skip palette pages.
 *  Sub-habits show a "Parent · Child" label so they read distinctly in the flat list. */
export function CommandHabitItems({ entries, today, onSelectHabit, disclose, query = '', disabled = false }: Readonly<CommandHabitItemsProps>) {
  const t = useTranslations()
  const locale = useLocale()
  return (
    <>
      {entries.map((entry) => {
        const { habit, parentTitle } = entry
        const status = buildSearchHabitStatus(habit, t, locale, today)
        const label = parentTitle ? `${parentTitle} · ${habit.title}` : habit.title
        return (
          <CommandRow
            key={habit.id}
            textMode="personal"
            disclose={disclose}
            disabled={disabled}
            leading={<HabitMark emoji={habit.emoji} title={habit.title} />}
            description={<><SearchHabitStatusLine status={status} /><HabitMatchLine habit={habit} query={query} /></>}
            accessibleLabel={status ? `${label} ${status.label}` : undefined}
            label={label}
            value={commandHabitValue(entry)}
            onSelect={() => onSelectHabit(habit)}
          />
        )
      })}
    </>
  )
}
