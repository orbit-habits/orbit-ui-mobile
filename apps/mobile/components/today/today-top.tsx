import { useStore } from 'zustand'
import type { HabitViewSearchField } from '@orbit/shared/hooks'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ActiveView, TodayLayout } from '@orbit/shared/stores'
import { formatLocaleDayMonth, parseAPIDate } from '@orbit/shared/utils'
import { buildTodayHeaderMenuItems, selectTodayHeaderMenuItem, type TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useAppTheme } from '@/lib/use-app-theme'
import { kitType } from '@/lib/theme'
import { ChevronLeft, ChevronRight, List, MoreVertical, Planet, Search, X } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import * as Menu from '@/components/ui/dropdown-menu'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { SIZES } from '@/components/kit/sizes'
import { usePageScroll } from '@/components/kit/page-scroll'
import { useScreen } from '@/components/kit/use-screen'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { HABIT_FREQUENCY_FILTER_OPTIONS } from '@orbit/shared/utils/habit-frequency-filter'
import { clearHabitViewFrequency } from '@/hooks/use-habit-view-search'
import { useCurrentDate } from '@/app/(tabs)/use-today-date'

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
export function TodayTop({ view, onChangeView, onSearch, menu }: Readonly<{ view: ActiveView; onChangeView: (view: ActiveView) => void; onSearch: () => void; menu?: ReactNode }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return (
    <TopBar
      views={<TodayViews value={view} onChange={onChangeView} />}
      tools={<>
        <TopTool label={t('nav.search')} onPress={onSearch}><Search size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>
        <NotificationBell />
        {menu}
      </>}
    />
  )
}

function TodayLayoutSwitch({ layout }: Readonly<{ layout: TodayLayout }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const setTodayLayout = useUIStore((state) => state.setTodayLayout)
  const Icon = layout === 'orbit' ? List : Planet
  return (
    <Press testID="today-layout-switch" pressScale={0.86} accessibilityRole="button" accessibilityLabel={t(layout === 'orbit' ? 'today.layout.list' : 'today.layout.orbit')}
      onPress={() => setTodayLayout(layout === 'orbit' ? 'list' : 'orbit')} style={styles.layoutSwitch}>
      <Icon size={24} strokeWidth={2} color={tokens.fg1} />
    </Press>
  )
}

/** The field that filters the habits of the list in place. Each view of the list shows it at all times. On Today it ends with the switch of the view, which leaves while the field has text. */
export function ListFilter({ field, layout }: Readonly<{ field: HabitViewSearchField; layout?: TodayLayout }>) {
  const text = useStore(field.store, (state) => state.text)
  const focusRequest = useStore(field.store, (state) => state.focusRequest)
  const frequency = useUIStore((state) => state.activeFilters.frequencyUnit)
  const labelKey = frequency && HABIT_FREQUENCY_FILTER_OPTIONS.find((option) => option.value === frequency)?.labelKey
  const { t } = useTranslation()
  const label = labelKey && t(labelKey)
  const line = useRef<View>(null)
  const showPart = usePageScroll()
  // A short window can scroll the field off screen while the keyboard is open.
  useEffect(() => {
    if (frequency && line.current) showPart?.(line.current, 0, SIZES.top.height)
  }, [frequency, showPart])
  const tokens = usePaperTokens()
  const { left, right } = useScreen()
  return (
    <View ref={line} collapsable={false} testID="list-filter" style={[styles.filter, styles.filterLine, label ? styles.wrapFilter : null, { paddingLeft: left, paddingRight: right }]}>
      <View style={[styles.fieldRoom, label ? styles.frequencyField : null]}>
        <Input label={t('habits.search.title')} hideLabel placeholder={t('habits.search.title')} value={text} focusRequest={focusRequest} onChange={field.changeText} onCancel={field.clear} autoComplete="off"
          trailing={text ? <Press testID="list-filter-clear" pressScale={0.86} accessibilityRole="button" accessibilityLabel={t('common.clear')} onPress={field.clear} style={styles.step}><X size={16} strokeWidth={2} color={tokens.fg3} /></Press> : null} />
      </View>
      {label ? <Press accessibilityRole="button" accessibilityLabel={t('habits.filter.clearNamed', { filter: label })} onPress={() => clearHabitViewFrequency(field)} style={styles.frequencyFilter}>
        <Text style={[kitType.note, { color: tokens.fg2 }]}>{label}</Text><X size={16} strokeWidth={2} color={tokens.fg3} />
      </Press> : null}
      {layout && !text ? <TodayLayoutSwitch layout={layout} /> : null}
    </View>
  )
}

function Held({ children }: Readonly<{ children: ReactNode }>) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{children}</View>
}

/** The filter field while the page loads: the same line, held still, with the room of the switch on Today. */
export function ListFilterLoading({ layout }: Readonly<{ layout?: TodayLayout }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const { left, right } = useScreen()
  const Icon = layout === 'list' ? Planet : List
  return (
    <Held>
      <View testID="list-filter-loading" style={[styles.filter, styles.filterLine, { paddingLeft: left, paddingRight: right }]}>
        <View style={[styles.field, styles.fieldRoom, { borderBottomColor: tokens.hairlineStrong }]}><Text numberOfLines={1} style={[styles.fieldWords, { color: tokens.fg3 }]}>{t('habits.search.title')}</Text></View>
        {layout ? <View style={styles.layoutSwitch}><Icon size={24} strokeWidth={2} color={tokens.fg1} /></View> : null}
      </View>
    </Held>
  )
}

/** The day row while the page loads: the same line, held still, so that the page does not move when the habits come. */
/** The day row while the habits of `day` load. With no day it names today. */
export function TodayDayRowLoading({ day }: Readonly<{ day?: string | null }>) {
  const { i18n } = useTranslation()
  const today = useCurrentDate()
  const tokens = usePaperTokens()
  const { small } = useScreen()
  return (
    <Held>
      <View testID="today-date-row-loading" style={[styles.day, small ? styles.daySmall : null]}>
        <View style={styles.step}><ChevronLeft size={20} strokeWidth={2} color={tokens.fg3} /></View>
        <View style={styles.date}><Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={[kitType.value, { color: tokens.fg2 }]}>{formatLocaleDayMonth(parseAPIDate(day ?? today), i18n.language)}</Text></View>
        <View style={styles.step}><ChevronRight size={20} strokeWidth={2} color={tokens.fg3} /></View>
        <View style={styles.gap} />
        <View style={styles.step}><MoreVertical size={24} strokeWidth={2} color={tokens.fg1} /></View>
      </View>
    </Held>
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
  filter: { paddingBottom: 8 },
  filterLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fieldRoom: { flex: 1, minWidth: 0 },
  wrapFilter: { flexWrap: 'wrap' },
  frequencyField: { flexBasis: 128 },
  frequencyFilter: { minHeight: 48, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  layoutSwitch: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  field: { minHeight: 48 + SIZES.field.line, justifyContent: 'center', borderBottomWidth: SIZES.field.line },
  fieldWords: { fontFamily: 'Geist_400Regular', fontSize: 17, lineHeight: 24 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  date: { minHeight: 44, minWidth: 44, flexShrink: 1, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  gap: { flex: 1 },
  off: { opacity: 0.4 },
})
