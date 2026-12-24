import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Trans, useTranslation } from 'react-i18next'
import { SPACING } from '@orbit/shared/theme'
import { buildSearchHabitStatus, buildSearchMatchLines, formatAPIDate, nowDate, type SearchHabitStatus } from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PillButton } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'
import { HabitCheck } from '@/components/habits/habit-check'
import { Press } from '@/components/kit/press'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { kitType } from '@/lib/theme'
import { HabitMark } from '@/components/kit/habit-mark'

const SEARCH_SKELETON_ROWS = ['first', 'second', 'third'] as const
const BONE_WIDTHS = ['58%', '40%', '66%'] as const

/** A search that waits holds the place of its results with rows of the same shape. */
export function Searching() {
  const { t } = useTranslation()
  return <View testID="search-skeleton" accessible accessibilityRole="progressbar" accessibilityLabel={t('habits.search.searching')} accessibilityState={{ busy: true }} accessibilityLiveRegion="polite">
    {SEARCH_SKELETON_ROWS.map((row, index) => <View key={row} testID="search-skeleton-row" style={styles.row}>
      <View style={styles.dot}><Skeleton variant="fill" grouped /></View>
      <View style={{ width: BONE_WIDTHS[index], height: 14 }}><Skeleton variant="fill" grouped /></View>
    </View>)}
  </View>
}

/** The words for a search with no result, and the way to create the habit. */
export function SearchEmpty({ query, onCreate, onClearSearch, showTitle = true }: Readonly<{
  query: string; onCreate?: () => void; onClearSearch?: () => void
  showTitle?: boolean
}>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return <View style={styles.empty}>
    {showTitle ? <Text style={[kitType.lead, { color: tokens.fg2 }]}><Trans i18nKey="habits.search.emptyTitle" values={{ query }} components={{ queryText: <Text /> }} /></Text> : null}
    <Text style={[kitType.note, { color: tokens.fg3 }]}>{t('habits.search.emptyBody')}</Text>
    <PillButton variant={onClearSearch ? 'ghost' : 'primary'} onPress={onClearSearch ?? onCreate}>{t(onClearSearch ? 'common.clear' : 'habits.search.create')}</PillButton>
  </View>
}

/** One habit that matches: its object, its name, and the place of the match in plain words. */
export function SearchResult({ habit, parentTitle = null, query, index = 0, today = formatAPIDate(nowDate()), onOpen, actionLabel, disabled = false }: Readonly<{ habit: NormalizedHabit; parentTitle?: string | null; today?: string; query: string; index?: number; onOpen: () => void; actionLabel?: string; disabled?: boolean }>) {
  const { t, i18n } = useTranslation()
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('row', index)
  const [clamped, setClamped] = useState(false)
  const matches = buildSearchMatchLines(query, habit, t)
  const status = buildSearchHabitStatus(habit, t, i18n.language, today)
  const partOf = parentTitle === null ? null : t('habits.search.partOf', { parent: parentTitle })
  const accessibleName = [actionLabel ?? t('habits.search.open', { name: habit.title }), ...(partOf ? [partOf] : []), ...(status ? [status.label] : []), ...matches.map((match) => match.text)].join(' ')
  return <View ref={anchor} collapsable={false} style={styles.line}>
    <Press role="button" accessibilityRole="button" testID="search-result-row" disabled={disabled} accessibilityLabel={accessibleName} accessibilityState={{ disabled }} onPress={onOpen} style={styles.open}>
      <HabitMark emoji={habit.emoji} title={habit.title} />
      <View style={styles.content}>
        <PersonalText onClampedChange={setClamped} size="md" leading="readable" tone="fg1">{habit.title}</PersonalText>
        {partOf ? <Text style={[kitType.note, { color: tokens.fg3 }]}>{partOf}</Text> : null}
        <SearchHabitStatusLine status={status} color={tokens.fg3} />
        {matches.map((match) => <Text key={match.id} style={[kitType.note, { color: tokens.fg3 }]}>{match.label}{match.fragment !== null ? <Text style={{ color: tokens.fg2 }}> {match.fragment}</Text> : null}</Text>)}
      </View>
    </Press>
    {actionLabel ? <PersonalTextDetails iconOnly clamped={clamped}>{habit.title}</PersonalTextDetails> : null}
  </View>
}

function SearchHabitStatusLine({ status, color }: Readonly<{ status: SearchHabitStatus | null; color: string }>) {
  if (!status) return null
  return <View style={styles.status}>
    {status.kind === 'done' ? <View importantForAccessibility="no-hide-descendants"><HabitCheck status="done" /></View> : null}
    <Text style={[kitType.note, { color }]}>{status.label}</Text>
  </View>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  dot: { width: 24, height: 24 },
  line: { flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 4 },
  content: { flex: 1, minWidth: 0 },
  status: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  empty: { alignItems: 'flex-start', paddingVertical: SPACING.s8, gap: 12 },
})
