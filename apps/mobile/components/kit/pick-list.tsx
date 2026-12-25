import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import type { PickListProps } from '@orbit/shared/contracts/kit'
import { searchByTitle } from '@orbit/shared/utils'
import { Input } from '@/components/ui/input'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { ChoiceRow } from './choice-row'
import { HabitMark } from './habit-mark'
import { usePaperTokens } from './paper'

const SEARCH_ABOVE = 4
const HEIGHT = 216
const PAGE = 20

/** Things of the account to choose from, as rows with a circle. A long list has a search and draws more rows only as a person scrolls to them. */
export function PickList({ label, habits = false, items, selected, full, searchLabel, searchMiss, onToggle }: Readonly<PickListProps>) {
  const tokens = usePaperTokens()
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(PAGE)
  const searching = query.trim() !== ''
  const matches = useMemo(() => (searching ? searchByTitle(items, query) : items), [items, query, searching])
  const search = (value: string) => { setQuery(value); setCount(PAGE) }
  const grow = ({ nativeEvent: { contentOffset, contentSize } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (count < matches.length && contentSize.height - contentOffset.y < HEIGHT * 3) setCount(count + PAGE)
  }
  return <>
    {items.length > SEARCH_ABOVE ? <Input kind="search" label={searchLabel} hideLabel placeholder={searchLabel} value={query} onChange={search} /> : null}
    {searching && matches.length === 0 ? <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, { color: tokens.fg3 }]}>{searchMiss}</Text> : null}
    <ScrollView accessibilityRole="list" accessibilityLabel={label} nestedScrollEnabled keyboardShouldPersistTaps="handled" scrollEventThrottle={100} onScroll={grow} style={styles.list}>
      {matches.slice(0, count).map((item) => {
        const on = selected.has(item.id)
        return <ChoiceRow key={item.id} multiple personal mark={habits ? <HabitMark emoji={item.emoji} title={item.title} /> : undefined} label={item.title} note={item.note} selected={on} disabled={!on && full} onSelect={() => onToggle(item.id)} />
      })}
    </ScrollView>
  </>
}

const styles = StyleSheet.create({ list: { maxHeight: HEIGHT, flexGrow: 0 } })
