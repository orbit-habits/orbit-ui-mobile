import { memo, useCallback, useLayoutEffect, useRef } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { SPACING } from '@orbit/shared/theme'
import { CommandGroups } from '@/components/command/command-groups'
import { ActionRow } from '@/components/ui/action-row'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { useFlowAnnouncement } from '@/hooks/use-flow-announcement'
import { useDrawnRows } from '@/hooks/use-drawn-rows'
import { DRAWN_ROWS } from '@orbit/shared/hooks/drawn-rows-core'
import { countSearchResults, type CommandHabitEntry } from '@orbit/shared/utils'
import { usePaperTokens } from '@/components/kit/paper'
import { kitType } from '@/lib/theme'
import { SearchEmpty, Searching, SearchResult } from './search-results'
import type { SearchScreenModel } from './use-search-screen'

function SearchPagination({ search }: Readonly<{ search: SearchScreenModel['search'] }>) {
  const { t } = useTranslation()
  return <View style={styles.pagination}><ActionRow>
    {search.page > 1 && <IconButton label={t('habits.search.previous')} disabled={search.busy} onClick={() => search.setPage(search.page - 1)}><ChevronLeft size={20} strokeWidth={1.5} accessible={false} /></IconButton>}
    {(search.data?.totalPages ?? 0) > search.page && <IconButton label={t('habits.search.next')} disabled={search.busy} onClick={() => search.setPage(search.page + 1)}><ChevronRight size={20} strokeWidth={1.5} accessible={false} /></IconButton>}
  </ActionRow></View>
}

function SearchStatus({ model }: Readonly<{ model: SearchScreenModel }>) {
  const { t } = useTranslation()
  const { search, entries, commandPage } = model
  const settled = search.text.trim().length > 0 && commandPage === null && !search.busy && !search.isError
  const spoken = settled ? (entries.length > 0 ? t('habits.search.line.count', { count: countSearchResults(entries, search.data) }) : t('habits.search.emptyTitle', { query: search.query }).replace(/<\/?queryText>/g, '')) : null
  const announcement = useFlowAnnouncement(spoken, 'search')
  return <Text testID="search-line-status" accessibilityLiveRegion="polite" style={styles.status}>{announcement}</Text>
}

const SearchRows = memo(function SearchRows({ entries, first, today, query, disabled, named, onOpen }: Readonly<{
  entries: readonly CommandHabitEntry[]; first: number; today: string; query: string; disabled: boolean; named: boolean; onOpen: (id: string) => void
}>) {
  return entries.map(({ habit, parentTitle }, index) => <SearchResult key={habit.id} parentTitle={parentTitle} index={first + index} today={today} habit={habit} disabled={disabled} query={query} onOpen={() => onOpen(habit.id)} actionLabel={named ? habit.title : undefined} />)
})

function SearchSections({ model }: Readonly<{ model: SearchScreenModel }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const drawn = useDrawnRows(model.sections)
  const latestOpen = useRef(model.selectHabit)
  useLayoutEffect(() => { latestOpen.current = model.selectHabit })
  const open = useCallback((id: string) => latestOpen.current(id), [])
  return drawn.map((section) => <View key={section.id}>
    {section.id === 'completed' && <Text accessibilityRole="header" style={[kitType.note, styles.heading, { color: tokens.fg3 }]}>{t(section.headingKey)}</Text>}
    {section.pieces.map((entries, piece) => <SearchRows key={entries[0]!.habit.id} entries={entries} first={piece * DRAWN_ROWS} today={model.search.today} query={model.search.resultQuery} disabled={model.actionPending} named={model.commandPage !== null} onOpen={open} />)}
  </View>)
}

/** The rows above the field: the habits that match, each with the place of the match, then the commands. */
export function SearchList({ model }: Readonly<{ model: SearchScreenModel }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { search, commandPage, entries, hideCreate } = model
  const showHabits = commandPage !== null || search.text.trim() !== ''
  return <>
    <SearchStatus model={model} />
    {showHabits && search.showLoading && entries.length === 0 ? <Searching /> : null}
    {showHabits && search.isError && <InlineLoadError message={t('habits.search.loadError')} onRetry={() => void search.refetch()} />}
    {showHabits && entries.length > 0 && <SearchSections model={model} />}
    {showHabits && !search.busy && !search.isError && <>
      {entries.length === 0 && (commandPage || !search.query) && model.commands.length === 0 && <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('command.empty')}</Text>}
      {entries.length === 0 && search.query.length > 0 && commandPage === null && <SearchEmpty query={search.query} onCreate={() => model.createHabit(search.query)} showTitle={false} />}
    </>}
    {!commandPage && <CommandGroups hideCreate={hideCreate} query={search.text} onSelect={model.selectCommand} />}
    {showHabits ? <SearchPagination search={search} /> : null}
  </>
}

const styles = StyleSheet.create({
  heading: { paddingTop: SPACING.s16, paddingBottom: SPACING.s4 },
  pagination: { flexDirection: 'row', gap: 12 },
  status: { position: 'absolute', width: 1, height: 1, opacity: 0 },
})
