import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { buildGuidedTimeZoneOptions, buildPreferencePickerModel, buildProfilePickerLabels, getClientTimeZone, getTimezoneList, suggestedTimeZones, TIME_ZONE_PAGE_SIZE, timeZoneCityName, timeZoneClock, timeZoneMatchesQuery, type PreferencePicker } from '@orbit/shared/utils'
import type { SupportedLocale } from '@orbit/shared/types/profile'
import { Answers } from '@/components/kit/answers'
import { Desk } from '@/components/kit/desk'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Caption } from '@/components/kit/words'
import { Check, Search } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'

const ZONES = getTimezoneList()

interface PreferenceDeskProps {
  picker: PreferencePicker
  selectedLanguage: SupportedLocale
  timeZone?: string | null
  weekStartDay?: number
  uses24HourClock?: boolean
  onClose: () => void
  onLanguageChange: (locale: SupportedLocale) => void
  onTimeZoneChange: (timeZone: string) => void
  onWeekStartChange: (day: 0 | 1) => void
  onClockFormatChange: (uses24HourClock: boolean) => void
}

interface ZoneRowProps {
  zone: string
  index: number
  on: boolean
  locale: string
  time: string
  onPress: () => void
}

function ZoneRow({ zone, index, on, locale, time, onPress }: Readonly<ZoneRowProps>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('answer', index)
  const city = timeZoneCityName(zone, locale)
  return (
    <Press ref={anchor} collapsable={false} accessibilityRole="radio" accessibilityLabel={`${city}, ${time}`} accessibilityState={{ checked: on }} onPress={onPress} style={styles.row}>
      <Text style={[kitType.row, styles.city, { color: tokens.fg1 }]}>{city}</Text>
      <Text style={[kitType.note, { color: tokens.fg3 }]}>{time}</Text>
      <View style={[styles.circle, on ? { backgroundColor: tokens.fg1 } : { borderWidth: 2, borderColor: tokens.trackEmpty }]}>
        {on ? <Check size={16} color={tokens.bg} strokeWidth={3.2} /> : null}
      </View>
    </Press>
  )
}

interface ZoneRowsProps {
  selected: string | null
  locale: string
  uses24HourClock: boolean | undefined
  searchLabel: string
  noResultsLabel: string
  showMoreLabel: string
  question: string
  onCommit: (zone: string) => void
}

function ZoneRows({ selected, locale, uses24HourClock, searchLabel, noResultsLabel, showMoreLabel, question, onCommit }: Readonly<ZoneRowsProps>) {
  const tokens = usePaperTokens()
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(TIME_ZONE_PAGE_SIZE)
  const [device] = useState(getClientTimeZone)
  const [now] = useState(() => new Date())
  const { quick, searched, visible, hasMore } = buildGuidedTimeZoneOptions({ zones: ZONES, selected, deviceTimeZone: device, query, locale, visibleCount: count })
  const suggested = searched ? [] : suggestedTimeZones(locale).filter((zone) => ZONES.includes(zone))
  const shown = [...new Set([...quick.filter((zone) => timeZoneMatchesQuery(zone, query, locale)), ...suggested, ...visible])]
  return (
    <>
      <Input kind="search" label={searchLabel} hideLabel name="timeZoneSearch" placeholder={searchLabel} trailing={<Search size={20} color={tokens.fg3} />} autoComplete="off" value={query} onChange={(value) => { setQuery(value); setCount(TIME_ZONE_PAGE_SIZE) }} />
      <View>
        <View accessibilityRole="radiogroup" accessibilityLabel={question}>
          {shown.map((zone, index) => <ZoneRow key={zone} zone={zone} index={index} on={zone === selected} locale={locale} time={timeZoneClock(zone, locale, uses24HourClock, now)} onPress={() => onCommit(zone)} />)}
        </View>
        {searched && visible.length === 0 ? <Caption>{noResultsLabel}</Caption> : null}
        {hasMore ? <PillButton variant="ghost" onPress={() => setCount((value) => value + TIME_ZONE_PAGE_SIZE)}>{showMoreLabel}</PillButton> : null}
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12 },
  city: { flex: 1 },
  circle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
})

/** The answers of the open word of the preferences, on the desk: a choice commits and closes it. */
export function PreferenceDesk({ picker, onClose, ...values }: Readonly<PreferenceDeskProps>) {
  const { t } = useTranslation()
  const labels = buildProfilePickerLabels(t)
  const model = buildPreferencePickerModel({ ...labels, ...values, activePicker: picker, ready: true })
  const commit = (isSelected: boolean, apply: () => void) => { onClose(); if (!isSelected) apply() }
  if (model.kind === 'timeZone') {
    return <Desk><ZoneRows selected={model.selected} locale={values.selectedLanguage} uses24HourClock={values.uses24HourClock} searchLabel={labels.timeZoneSearchLabel} noResultsLabel={labels.timeZoneNoResultsLabel} showMoreLabel={labels.timeZoneShowMoreLabel} question={labels.pickerTitles.timeZone} onCommit={(zone) => commit(zone === model.selected, () => model.onCommit(zone))} /></Desk>
  }
  const byValue = new Map(model.options.map((option) => [String(option.value), option.value]))
  return (
    <Desk note={picker === 'weekStart' ? labels.pickerDescriptions.weekStart : undefined}>
      <Answers label={model.label} options={model.options.map((option) => ({ value: String(option.value), label: option.label }))} value={model.selected === null ? null : String(model.selected)} onChange={(value) => commit(value === String(model.selected), () => model.onCommit(byValue.get(value)!))} />
    </Desk>
  )
}
