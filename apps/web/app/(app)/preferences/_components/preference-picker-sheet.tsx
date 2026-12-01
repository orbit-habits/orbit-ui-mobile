'use client'

import { ChevronDown } from '@/components/ui/icons'

import { IconButton } from '@/components/ui/icon-button'

import { useEffect, useMemo, useRef, useState } from 'react'
import { motionPresets } from '@orbit/shared/theme'
import { buildGuidedTimeZoneOptions, filterTimeZones, buildPreferencePickerModel, getClientTimeZone, getTimezoneList, TIME_ZONE_PAGE_SIZE, type PreferencePicker } from '@orbit/shared/utils'
import type { SupportedLocale } from '@orbit/shared/types/profile'

import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { RadioRow } from '@/components/ui/select-check'
import { RadioGroup } from '@/components/ui/radio-group'
import { Input } from '@/components/ui/input'
import { OptionCard } from '@/components/ui/option-card'
import { useFlag } from '@/hooks/use-flag'
import { useViewportMatch } from '@/hooks/use-viewport-match'

export type { PreferencePicker }

const TIME_ZONE_OPTIONS = getTimezoneList()

function PickerOptions<Value extends string | number>({
  label,
  options,
  selected,
  onCommit,
}: Readonly<{
  label: string
  options: readonly { value: Value; label: string }[]
  selected: Value | null
  onCommit: (value: Value) => void
}>) {
  const [draft, setDraft] = useState<Value | null>(null)
  const draftRef = useRef<Value | null>(null)
  const checked = draft ?? selected
  const selectDraft = (next: Value) => {
    draftRef.current = next
    setDraft(next)
  }
  const commitDraft = () => {
    const pending = draftRef.current ?? selected
    if (pending !== null) onCommit(pending)
  }

  return (
    <RadioGroup aria-label={label} onCommit={commitDraft}>
      {options.map((option) => (
        <RadioRow
          key={String(option.value)}
          label={option.label}
          selected={checked === option.value}
          onSelect={() => selectDraft(option.value)}
        />
      ))}
    </RadioGroup>
  )
}

function QuickOptions<Value extends string | number>({ label, options, selected, onCommit }: Readonly<{
  label: string
  options: readonly { value: Value; label: string }[]
  selected: Value | null
  onCommit: (value: Value) => void
}>) {
  const [answer, setAnswer] = useState<Value | null>(null)
  return (
    <fieldset aria-label={label} data-option-group="" className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
      {options.map((option) => (
        <OptionCard key={String(option.value)} label={option.label} selected={(answer ?? selected) === option.value} onSelect={() => { setAnswer(option.value); onCommit(option.value) }} />
      ))}
    </fieldset>
  )
}

function TimeZoneOptions({
  selected,
  searchLabel,
  noResultsLabel,
  showMoreLabel,
  onCommit,
}: Readonly<TimeZoneOptionsProps>) {
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(TIME_ZONE_PAGE_SIZE)
  const filtered = useMemo(() => filterTimeZones(TIME_ZONE_OPTIONS, query), [query])
  const ordered = selected && filtered.includes(selected)
    ? [selected, ...filtered.filter((option) => option !== selected)]
    : filtered
  const visible = ordered.slice(0, visibleCount)

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-2 font-sans text-sm text-[var(--fg-2)]">
        <span>{searchLabel}</span>
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setVisibleCount(TIME_ZONE_PAGE_SIZE)
          }}
          className="form-input orbit-field-hover mb-1"
          style={{ borderRadius: 12 }}
          placeholder={searchLabel}
        />
      </label>
      <PickerOptions
        label={searchLabel}
        options={visible.map((option) => ({ label: option, value: option }))}
        selected={selected ?? null}
        onCommit={onCommit}
      />
      {visible.length === 0 ? (
        <p className="m-0 px-1 py-4 text-sm text-[var(--fg-3)]">{noResultsLabel}</p>
      ) : null}
      {visibleCount < ordered.length ? (
        <div>
          <IconButton label={showMoreLabel} onClick={() => setVisibleCount((count) => count + TIME_ZONE_PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
        </div>
      ) : null}
    </div>
  )
}

interface TimeZoneOptionsProps {
  selected?: string | null
  questionLabel: string
  searchLabel: string
  noResultsLabel: string
  showMoreLabel: string
  onCommit: (timeZone: string) => void
}

function GuidedTimeZoneOptions({ selected, questionLabel, searchLabel, noResultsLabel, showMoreLabel, onCommit }: Readonly<TimeZoneOptionsProps>) {
  const [query, setQuery] = useState('')
  const [visibleCount, setVisibleCount] = useState(TIME_ZONE_PAGE_SIZE)
  const [deviceTimeZone] = useState(getClientTimeZone)
  const [answer, setAnswer] = useState<string | null>(null)
  const { quick, searched, visible, hasMore } = buildGuidedTimeZoneOptions({ zones: TIME_ZONE_OPTIONS, selected, deviceTimeZone, query, visibleCount })
  const option = (zone: string) => <OptionCard key={zone} wide personal label={zone} selected={zone === (answer ?? selected)} onSelect={() => { setAnswer(zone); onCommit(zone) }} />
  return (
    <div data-time-zone-question="" className="flex flex-col gap-3">
      <fieldset aria-label={questionLabel} data-option-group="" className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">{quick.map(option)}</fieldset>
      <Input kind="search" label={searchLabel} name="timeZoneSearch" autoComplete="off" value={query} onChange={(value) => { setQuery(value); setVisibleCount(TIME_ZONE_PAGE_SIZE) }} />
      {searched && visible.length === 0 ? <p role="status" className="text-center text-sm text-[var(--fg-3)]">{noResultsLabel}</p> : null}
      {visible.length > 0 ? <fieldset aria-label={searchLabel} data-option-group="" className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">{visible.map(option)}</fieldset> : null}
      {hasMore ? <div className="flex justify-center">
        <IconButton label={showMoreLabel} onClick={() => setVisibleCount((count) => count + TIME_ZONE_PAGE_SIZE)}><ChevronDown size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      </div> : null}
    </div>
  )
}

interface PreferencePickerSheetProps {
  activePicker: PreferencePicker | null
  mounted: boolean
  selectedLanguage: SupportedLocale
  timeZone?: string | null
  weekStartDay?: number
  uses24HourClock?: boolean
  weekStartOptions: { value: 0 | 1; label: string }[]
  clockFormatOptions: { value: '24h' | '12h'; label: string }[]
  pickerTitles: Record<PreferencePicker, string>
  pickerDescriptions: Partial<Record<PreferencePicker, string>>
  timeZoneSearchLabel: string
  timeZoneNoResultsLabel: string
  timeZoneShowMoreLabel: string
  onClose: () => void
  onLanguageChange: (locale: SupportedLocale) => void
  onTimeZoneChange: (timeZone: string) => void
  onWeekStartChange: (day: 0 | 1) => void
  onClockFormatChange: (uses24HourClock: boolean) => void
}

function PickerContent({
  props,
  commitSelection,
}: Readonly<{
  props: PreferencePickerSheetProps
  commitSelection: (apply: () => void, settle: boolean) => void
}>) {
  const guided = useFlag('orbit_guided_flows')
  if (props.activePicker === null) return null
  const model = buildPreferencePickerModel({ ...props, activePicker: props.activePicker, ready: props.mounted })
  if (model.kind === 'timeZone') {
    const TimeZones = guided ? GuidedTimeZoneOptions : TimeZoneOptions
    return <TimeZones
      selected={model.selected}
      questionLabel={props.pickerTitles.timeZone}
      searchLabel={props.timeZoneSearchLabel}
      noResultsLabel={props.timeZoneNoResultsLabel}
      showMoreLabel={props.timeZoneShowMoreLabel}
      onCommit={(value) => commitSelection(() => model.onCommit(value), guided)}
    />
  }
  const Options = guided ? QuickOptions : PickerOptions
  return <Options
    label={model.label}
    options={model.options}
    selected={model.selected}
    onCommit={(value) => commitSelection(() => model.onCommit(value), guided)}
  />
}

export function PreferencePickerSheet(props: Readonly<PreferencePickerSheetProps>) {
  const { activePicker, pickerTitles, pickerDescriptions, onClose } = props
  const { sheetRef, closeSheet } = useSheetHost()
  const reducedMotion = useViewportMatch('(prefers-reduced-motion: reduce)')
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(settleTimer.current), [])
  const close = (apply: () => void) => closeSheet(() => {
    onClose()
    apply()
  })
  const commitSelection = (apply: () => void, settle: boolean) => {
    clearTimeout(settleTimer.current)
    if (!settle || reducedMotion) close(apply)
    else settleTimer.current = setTimeout(() => close(apply), motionPresets.selection.enterDuration)
  }
  if (activePicker === null) return null

  return (
    <Sheet ref={sheetRef} open onClose={onClose} title={pickerTitles[activePicker]}>
      {pickerDescriptions[activePicker] ? <p className="mb-3 text-sm text-[var(--fg-3)]">
        {pickerDescriptions[activePicker]}
      </p> : null}
      <PickerContent props={props} commitSelection={commitSelection} />
    </Sheet>
  )
}
