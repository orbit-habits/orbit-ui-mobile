import { useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ActiveView } from '@orbit/shared/stores'
import { buildTodayHeaderMenuItems, selectTodayHeaderMenuItem, type TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useAppTheme } from '@/lib/use-app-theme'
import { kitType } from '@/lib/theme'
import { ChevronLeft, ChevronRight, MoreVertical, Search, X } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import * as Menu from '@/components/ui/dropdown-menu'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { TopBar, TopTool } from '@/components/kit/top-bar'

type MenuProps = Pick<TodayDateControlProps, 'selectLabel' | 'collapseLabel' | 'refreshLabel' | 'completedLabel' | 'allCollapsed' | 'showCompleted' | 'isFetching' | 'nothingToSelect' | 'onToggleSelect' | 'onToggleCollapse' | 'onRefresh' | 'onToggleCompleted' | 'moreLabel' | 'menuHeading'>

/** The views of the page as words: the one that is open has the ink, the others are quiet. */
export function TodayViews({ value, onChange }: Readonly<{ value: ActiveView; onChange: (view: ActiveView) => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const views: [ActiveView, string][] = [['today', t('habits.viewToday')], ['all', t('habits.viewAll')], ['general', t('habits.viewGeneral')]]
  return (
    <View testID="habit-view-switch" accessibilityRole="tablist" accessibilityLabel={t('habits.viewsLabel')} style={styles.views}>
      {views.map(([view, label]) => (
        <Press key={view} pressScale={0.94} accessibilityRole="tab" accessibilityState={{ selected: value === view }} accessibilityLabel={label} onPress={() => onChange(view)} style={styles.view}>
          <Text maxFontSizeMultiplier={1.3} style={[kitType.view, { color: value === view ? tokens.fg1 : tokens.fg3 }]}>{label}</Text>
        </Press>
      ))}
    </View>
  )
}

/** The list menu: select, collapse, refresh, show or hide done, the filter and the theme. */
export function TodayListMenu(props: Readonly<MenuProps>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit)
  const setFilters = useUIStore((state) => state.setFilters)
  const { currentTheme, toggleTheme } = useAppTheme()
  const [open, setOpen] = useState(false)
  const [frequency, setFrequency] = useState(false)
  useResetOnTodayReset(() => setOpen(false))
  const dark = currentTheme === 'dark'
  const base = buildTodayHeaderMenuItems(props, frequency, frequencyUnit, t)
  const items = frequency ? base : [...base, { id: 'theme', label: t(dark ? 'settings.theme.switchToLight' : 'settings.theme.switchToDark') }]
  return (
    <Menu.Root open={open} onOpenChange={(next) => { if (next) setFrequency(false); setOpen(next) }}>
      <Menu.Trigger asChild>
        <TopTool label={props.moreLabel} onPress={() => setOpen(true)}><MoreVertical size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>
      </Menu.Trigger>
      <Menu.Content key={frequency ? 'frequency' : 'options'} title={frequency ? t('habits.frequencyFilter') : props.moreLabel} shortTitle={frequency ? t('habits.frequencyFilter') : props.menuHeading} items={items}
        onSelect={(id) => {
          if (!frequency && id === 'theme') { toggleTheme(); return }
          selectTodayHeaderMenuItem(id, frequency, frequencyUnit, {
            onToggleSelect: props.onToggleSelect, onToggleCollapse: props.onToggleCollapse, onRefresh: props.onRefresh, onToggleCompleted: props.onToggleCompleted,
            setFrequencyUnit: (value) => setFilters({ frequencyUnit: value }),
            openFrequencyMenu: () => { setFrequency(true); setOpen(true) },
          })
        }} />
    </Menu.Root>
  )
}

/** The top line of the page: the views at the left, search and notices at the right. */
export function TodayTop({ view, onChangeView, searchLabel, onSearch, menu }: Readonly<{ view: ActiveView; onChangeView: (view: ActiveView) => void; searchLabel: string; onSearch: () => void; menu?: ReactNode }>) {
  const tokens = usePaperTokens()
  return (
    <TopBar
      views={<TodayViews value={view} onChange={onChangeView} />}
      tools={<>
        <TopTool label={searchLabel} onPress={onSearch}><Search size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>
        <NotificationBell />
        {menu}
      </>}
    />
  )
}

/** The field that filters the habits of the list in place. Each view of the list shows it at all times. */
export function ListFilter({ text, onText, onClear }: Readonly<{ text: string; onText: (text: string) => void; onClear: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { small } = useScreen()
  return (
    <View testID="list-filter" style={[styles.filter, small ? styles.daySmall : null]}>
      <Input label={t('habits.search.title')} hideLabel placeholder={t('habits.search.title')} value={text} onChange={onText} onCancel={onClear} autoComplete="off"
        trailing={text ? <Press testID="list-filter-clear" pressScale={0.86} accessibilityRole="button" accessibilityLabel={t('common.clear')} onPress={onClear} style={styles.step}><X size={16} strokeWidth={2} color={tokens.fg3} /></Press> : null} />
    </View>
  )
}

/** The day: the way to the day before and after, the date, how many are done, and the list menu. */
export function TodayDayRow({ date, progressLabel, menu }: Readonly<{ date: Pick<TodayDateControlProps, 'dayName' | 'numericDate' | 'rowDate' | 'isTodaySelected' | 'isTomorrow' | 'nextDisabled' | 'previousLabel' | 'goToTodayLabel' | 'nextLabel' | 'onGoToPreviousDay' | 'onGoToToday' | 'onGoToNextDay'>; progressLabel: string; menu: ReactNode }>) {
  const tokens = usePaperTokens()
  const { small } = useScreen()
  return (
    <View testID="today-date-row" style={[styles.day, small ? styles.daySmall : null]}>
      <Press pressScale={0.86} accessibilityRole="button" accessibilityLabel={date.previousLabel} onPress={date.onGoToPreviousDay} style={styles.step}><ChevronLeft size={20} strokeWidth={2} color={tokens.fg3} /></Press>
      <Press pressScale={0.94} accessibilityRole="button" accessibilityLabel={`${date.dayName}, ${date.numericDate}${date.isTodaySelected ? '' : `, ${date.goToTodayLabel}`}`} accessibilityState={{ disabled: date.isTodaySelected }}
        onPress={() => { if (!date.isTodaySelected) date.onGoToToday() }} style={styles.date}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[kitType.value, { color: tokens.fg2 }]}>{!small && date.rowDate.weekday ? `${date.rowDate.weekday}, ` : ''}{date.rowDate.date}</Text>
      </Press>
      <Press pressScale={0.86} accessibilityRole="button" accessibilityLabel={date.nextLabel} accessibilityState={{ disabled: date.nextDisabled }} disabled={date.nextDisabled} onPress={date.onGoToNextDay} style={[styles.step, date.nextDisabled ? styles.off : null]}>
        <ChevronRight size={20} strokeWidth={2} color={tokens.fg3} />
      </Press>
      <View style={styles.gap} />
      <Text key={date.isTomorrow ? date.dayName : progressLabel} numberOfLines={1} maxFontSizeMultiplier={1.3} accessibilityLabel={date.isTomorrow ? date.dayName : progressLabel} style={[kitType.value, { fontFamily: 'Geist_500Medium', color: tokens.fg1 }]}>{date.isTomorrow ? date.dayName : progressLabel}</Text>
      {menu}
    </View>
  )
}

const styles = StyleSheet.create({
  views: { flexDirection: 'row', alignItems: 'center', gap: SIZES.views.gap },
  view: { minHeight: 44, justifyContent: 'center' },
  daySmall: { paddingHorizontal: SIZES.top.sideSmall },
  day: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIZES.top.side, minHeight: 44, gap: 0 },
  filter: { paddingHorizontal: SIZES.top.side, paddingBottom: 8 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  date: { minHeight: 44, minWidth: 44, flexShrink: 1, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  gap: { flex: 1 },
  off: { opacity: 0.4 },
})
