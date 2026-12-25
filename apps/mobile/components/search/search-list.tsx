import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { SPACING } from '@orbit/shared/theme'
import { CommandGroups } from '@/components/command/command-groups'
import { ActionRow } from '@/components/ui/action-row'
import { IconButton } from '@/components/ui/icon-button'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { useFlowAnnouncement } from '@/hooks/use-flow-announcement'
import { countSearchResults } from '@orbit/shared/utils'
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

/** The rows above the field: the habits that match, each with the place of the match, then the commands. */
export function SearchList({ model }: Readonly<{ model: SearchScreenModel }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { search, commandPage, entries, sections, hideCreate } = model
  const showHabits = commandPage !== null || search.text.trim() !== ''
  return <>
    <SearchStatus model={model} />
    {showHabits && search.showLoading ? <Searching /> : null}
    {showHabits && search.isError && <InlineLoadError message={t('habits.search.loadError')} onRetry={() => void search.refetch()} />}
    {showHabits && !search.busy && !search.isError && <>
      {sections.map((section) => <View key={section.id}>
        {section.id === 'completed' && <Text accessibilityRole="header" style={[kitType.note, styles.heading, { color: tokens.fg3 }]}>{t(section.headingKey)}</Text>}
        {section.entries.map(({ habit, parentTitle }, index) => <SearchResult key={habit.id} parentTitle={parentTitle} index={index} today={search.today} habit={habit} disabled={model.actionPending} query={search.query} onOpen={() => model.selectHabit(habit.id)} actionLabel={commandPage ? habit.title : undefined} />)}
      </View>)}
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
