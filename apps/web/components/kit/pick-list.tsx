'use client'

import { useCallback, useMemo, useState } from 'react'
import type { PickListProps } from '@orbit/shared/contracts/kit'
import { searchByTitle } from '@orbit/shared/utils'
import { Input } from '@/components/ui/input'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { choiceRowHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'
import { ChoiceRow } from './choice-row'
import { HabitMark } from './habit-mark'

const SEARCH_ABOVE = 4

/** Things of the account to choose from, as rows with a circle. A long list has a search and draws only the rows near the screen. */
export function PickList({ label, habits = false, items, selected, full, searchLabel, searchMiss, onToggle }: Readonly<PickListProps>) {
  const [query, setQuery] = useState('')
  const searching = query.trim() !== ''
  const rows = useMemo(() => (searching ? searchByTitle(items, query) : items).map((item) => ({ key: item.id, item })), [items, query, searching])
  const rowHeight = useCallback(({ item }: (typeof rows)[number], room: RowRoom) => choiceRowHeight({ title: item.title, notes: item.note ? [item.note] : [], marked: habits }, room), [habits])
  const renderRow = useCallback(({ item }: (typeof rows)[number]) => {
    const on = selected.has(item.id)
    return <ChoiceRow multiple personal mark={habits ? <HabitMark emoji={item.emoji} title={item.title} /> : undefined} label={item.title} note={item.note} selected={on} disabled={!on && full} onSelect={() => onToggle(item.id)} />
  }, [habits, selected, full, onToggle])
  return <>
    {items.length > SEARCH_ABOVE ? <Input kind="search" label={searchLabel} hideLabel placeholder={searchLabel} name="pick-search" value={query} onChange={setQuery} /> : null}
    {searching && rows.length === 0 ? <p role="status" className="k-cap">{searchMiss}</p> : null}
    <fieldset aria-label={label} className="min-w-0 max-h-[216px] overflow-y-auto overscroll-contain">
      <VirtualRows still rows={rows} estimate={rowHeight} renderRow={renderRow} />
    </fieldset>
  </>
}
