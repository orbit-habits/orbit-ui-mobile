'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { buildGuidedTimeZoneOptions, buildPreferencePickerModel, buildProfilePickerLabels, getClientTimeZone, getTimezoneList, suggestedTimeZones, TIME_ZONE_PAGE_SIZE, timeZoneCityName, timeZoneClock, timeZoneMatchesQuery, type PreferencePicker } from '@orbit/shared/utils'
import type { SupportedLocale } from '@orbit/shared/types/profile'
import { Answers } from '@/components/kit/answers'
import { Desk } from '@/components/kit/desk'
import { Check, Search } from '@/components/ui/icons'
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
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(TIME_ZONE_PAGE_SIZE)
  const [device] = useState(getClientTimeZone)
  const [now] = useState(() => new Date())
  const { quick, searched, visible, hasMore } = buildGuidedTimeZoneOptions({ zones: ZONES, selected, deviceTimeZone: device, query, locale, visibleCount: count })
  const suggested = searched ? [] : suggestedTimeZones(locale).filter((zone) => ZONES.includes(zone))
  const shown = [...new Set([...quick.filter((zone) => timeZoneMatchesQuery(zone, query, locale)), ...suggested, ...visible])]
  return (
    <>
      <Input kind="search" label={searchLabel} hideLabel name="timeZoneSearch" placeholder={searchLabel} trailing={<Search size={20} aria-hidden="true" />} autoComplete="off" value={query} onChange={(value) => { setQuery(value); setCount(TIME_ZONE_PAGE_SIZE) }} />
      <div data-desk-list="" className="max-h-[176px] overflow-y-auto">
      <div role="radiogroup" aria-label={question} className="k-list">
        {shown.map((zone) => {
          const on = zone === selected
          return (
            <div key={zone} className="k-cell-line">
              <button type="button" role="radio" aria-checked={on} data-scene="answer" className="k-cell" onClick={() => onCommit(zone)}>
                <span className="k-txt"><b translate="no">{timeZoneCityName(zone, locale)}</b></span>
                <span className="k-val">{timeZoneClock(zone, locale, uses24HourClock, now)}</span>
                <span aria-hidden="true" className={`k-check -mr-3${on ? ' k-on' : ''}`}><i><Check size={16} strokeWidth={3.2} /></i></span>
              </button>
            </div>
          )
        })}
      </div>
        {hasMore ? <PillButton variant="ghost" onClick={() => setCount((value) => value + TIME_ZONE_PAGE_SIZE)}>{showMoreLabel}</PillButton> : null}
      </div>
      {searched && visible.length === 0 ? <p role="status" className="k-cap">{noResultsLabel}</p> : null}
    </>
  )
}

/** The answers of the open word of the preferences, on the desk: a choice commits and closes it. */
export function PreferenceDesk({ picker, onClose, ...values }: Readonly<PreferenceDeskProps>) {
  const t = useTranslations()
  const labels = buildProfilePickerLabels(t)
  const model = buildPreferencePickerModel({ ...labels, ...values, activePicker: picker, ready: true })
  const commit = (isSelected: boolean, apply: () => void) => { onClose(); if (!isSelected) apply() }
  if (model.kind === 'timeZone') {
    return <Desk><ZoneRows selected={model.selected} locale={values.selectedLanguage} uses24HourClock={values.uses24HourClock} searchLabel={labels.timeZoneSearchLabel} noResultsLabel={labels.timeZoneNoResultsLabel} showMoreLabel={labels.timeZoneShowMoreLabel} question={labels.pickerTitles.timeZone} onCommit={(zone) => commit(zone === model.selected, () => model.onCommit(zone))} /></Desk>
  }
  const byValue = new Map(model.options.map((option) => [String(option.value), option.value]))
  return (
    <Desk note={picker === 'weekStart' ? labels.pickerDescriptions.weekStart : undefined}>
      <Answers label={model.label} options={model.options.map((option) => ({ value: String(option.value), label: option.label }))} value={model.selected === null ? null : String(model.selected)} onChange={(value, via) => { if (via !== 'arrow') commit(value === String(model.selected), () => model.onCommit(byValue.get(value)!)) }} />
    </Desk>
  )
}
