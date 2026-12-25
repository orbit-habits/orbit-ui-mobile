'use client'

import { memo, useCallback, useLayoutEffect, useRef } from 'react'
import { CommandGroup } from 'cmdk'
import { useLocale, useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { buildSearchHabitStatus, type CommandHabitEntry, type SearchSection } from '@orbit/shared/utils'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitMatchLine } from '@/components/search/habit-match-line'
import { SearchHabitStatusLine } from '@/components/search/search-habit-status'
import { useDrawnRows } from '@/hooks/use-drawn-rows'
import { GROUP_CLASS } from './command-menu-chrome'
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

const CommandHabitItems = memo(function CommandHabitItems({ entries, today, onSelectHabit, disclose, query = '', disabled = false }: Readonly<CommandHabitItemsProps>) {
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
})

/** The groups of habit rows of the search, log and skip pages of the palette. A sub-habit shows "Parent · Child", so it reads distinctly in the flat list. A new selection gives new handlers to this group only, so no row draws again. */
export function CommandHabitSections({ sections, onSelectHabit, today, disclose, disabled, query }: Readonly<Omit<CommandHabitItemsProps, 'entries'> & { sections: readonly SearchSection[] }>) {
  const t = useTranslations()
  const drawn = useDrawnRows(sections)
  const latestSelect = useRef(onSelectHabit)
  useLayoutEffect(() => { latestSelect.current = onSelectHabit })
  const select = useCallback((habit: NormalizedHabit) => latestSelect.current(habit), [])
  return drawn.map((section) => (
    <CommandGroup key={section.id} heading={t(section.headingKey)} className={GROUP_CLASS} data-command-group={section.id}>
      {section.pieces.map((entries) => <CommandHabitItems key={entries[0]!.habit.id} entries={entries} today={today} disclose={disclose} disabled={disabled} query={query} onSelectHabit={select} />)}
    </CommandGroup>
  ))
}
