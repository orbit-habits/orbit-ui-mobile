'use client'

import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { TimeFieldProps } from '@orbit/shared/contracts/forms'
import {
  DAY_PERIODS,
  resolveHourCycle,
  changeTimeFieldInput,
  commitTimeFieldPickerDraft,
  initialTimeFieldPickerDraft,
  presentTimeFieldValue,
  parseTypedTimeFieldValue,
  reconcileTimeFieldInput,
  selectTimeFieldHour,
  selectTimeFieldMinute,
  selectTimeFieldPeriod,
  HOURS_12,
  HOURS_24,
  MINUTES,
  padTimePart,
  to12Hour,
  type DayPeriod,
} from '@orbit/shared/utils'
import { Clock3, X } from '@/components/ui/icons'
import { PillButton } from '@/components/ui/pill-button'
import { Proposed } from '@/components/ui/proposed'
import { RadioGroup, RadioItem } from '@/components/ui/radio-group'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useProfile } from '@/hooks/use-profile'
import { revealFocusedControl } from '@/lib/focus-scroll'

interface TimeColumnProps {
  values: readonly (number | string)[]
  selected: number | string
  formatValue: (value: number | string) => string
  label: string
  onSelect: (value: number | string) => void
}

function TimeOption({
  formattedValue,
  selected,
  onSelect,
}: Readonly<{
  formattedValue: string
  selected: boolean
  onSelect: () => void
}>) {

  return (
    <RadioItem selected={selected} onSelect={onSelect}><button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`orbit-selection-ring orbit-press-content w-full min-h-[var(--touch-min)] rounded-[12px] py-2 text-center text-base transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--fg-1)] ${
        selected
          ? 'bg-[var(--bg-hover)] text-[var(--fg-1)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]'
          : 'text-[var(--fg-1)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)]'
      }`}
      style={{ fontFamily: 'var(--font-sans)', fontVariantNumeric: 'tabular-nums' }}
    >
      <span className="inline-block">{formattedValue}</span>
    </button></RadioItem>
  )
}

function TimeColumn({ values, selected, formatValue, label, onSelect }: Readonly<TimeColumnProps>) {
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const revealSelected = () => {
      const option = list.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      if (!option) return
      list.scrollTop = option.offsetTop - list.clientHeight / 2 + option.clientHeight / 2
    }
    revealSelected()
    const observer = new ResizeObserver(revealSelected)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={listRef} data-focus-inset="" onFocusCapture={revealFocusedControl} className="relative h-full min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]">
      <RadioGroup aria-label={label}>
        {values.map((option) => (
          <TimeOption
            key={String(option)}
            formattedValue={formatValue(option)}
            selected={option === selected}
            onSelect={() => onSelect(option)}
          />
        ))}
      </RadioGroup>
    </div>
  )
}

interface TimeEntryProps {
  canClear: boolean
  clearLabel: string
  descriptionId: string
  disabled: boolean
  error?: string
  hint?: string
  inputId: string
  inputValue: string
  label: string
  onBlur: () => void
  onChange: (event: ChangeEvent<HTMLInputElement>) => void
  onClear?: () => void
  onFocus: () => void
  onOpenPicker: () => void
  onSubmit?: () => void
  open: boolean
  placeholder?: string
  proposed?: { label: string }
  selectTimeLabel: string
  usesNumericKeyboard: boolean
}

function timeEntryInputClass(canClear: boolean, error: string | undefined, proposed: boolean) {
  const line = error ? 'border-[var(--status-bad-text)] focus-visible:border-[var(--fg-1)]' : 'border-[var(--hairline-strong)] focus-visible:border-[var(--fg-1)]'
  const color = proposed ? 'text-[var(--fg-3)]' : 'text-[var(--fg-1)]'
  const paddingRight = canClear ? 'pr-[calc(2*var(--touch-min)+var(--orbit-space-8))]' : 'pr-[calc(var(--touch-min)+var(--orbit-space-8))]'
  return `min-h-[54px] w-full rounded-none border-0 border-b-[1.5px] border-solid bg-transparent px-0 text-[17px] placeholder:text-[var(--fg-3)] caret-[var(--primary-soft)] ${color} outline-none forced-colors:border-b-2 forced-colors:focus-visible:border-[Highlight] ${paddingRight} ${line} disabled:opacity-60`
}

function TimeEntry(props: Readonly<TimeEntryProps>) {
  const {
    canClear, clearLabel, descriptionId, disabled, error, hint, inputId, inputValue,
    label, onBlur, onChange, onClear, onFocus, onOpenPicker, open, placeholder,
    proposed, selectTimeLabel, usesNumericKeyboard, onSubmit,
  } = props
  const isProposed = Boolean(proposed)
  return (
    <>
      <label htmlFor={inputId} className="k-label">{label}</label>
      <Proposed keepMounted inset appearance={error ? 'plain' : undefined} proposed={isProposed} scope="field" label={proposed?.label ?? ''}>
        <div className="relative">
          <input
            id={inputId}
            type="text"
            value={inputValue}
            onChange={onChange}
            onFocus={onFocus}
            onBlur={onBlur}
            onKeyDown={(event) => { if (event.key === 'Enter' && onSubmit) { event.preventDefault(); onSubmit() } }}
            disabled={disabled}
            placeholder={placeholder}
            inputMode={usesNumericKeyboard ? 'numeric' : 'text'}
            data-hour-cycle={usesNumericKeyboard ? 'h23' : 'h12'}
            data-focus-perimeter=""
            aria-invalid={error ? true : undefined}
            aria-describedby={error || hint ? descriptionId : undefined}
            className={timeEntryInputClass(canClear, error, isProposed)}
          />
          <button
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={`${label}: ${selectTimeLabel}`}
            onClick={onOpenPicker}
            className="press-hit-layer absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-full text-[var(--fg-3)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] disabled:opacity-60 transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)]"
            style={{ right: canClear ? TOUCH_TARGET_MIN + 4 : 4, width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN }}
          >
            <Clock3 size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          {canClear ? (
            <button
              type="button"
              onClick={onClear}
              aria-label={clearLabel}
              className="press-hit-layer absolute right-1 top-1/2 grid -translate-y-1/2 place-items-center rounded-full text-[var(--fg-3)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] transition-[background-color,scale] duration-[var(--dur-hover-control),var(--dur-press)] ease-[var(--ease-standard),var(--ease-out)]"
              style={{ width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN }}
            >
              <X size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </Proposed>
      {error || hint ? (
        <span id={descriptionId} role={error ? 'alert' : undefined} className={`text-xs ${error ? 'text-[var(--status-bad-text)]' : 'text-[var(--fg-3)]'}`}>
          {error ?? hint}
        </span>
      ) : null}
    </>
  )
}

export function TimeField({
  label,
  proposed,
  id,
  value,
  onChange,
  onClear,
  onTyping,
  commitTypedClearOnBlur = false,
  commitOnBlur = false,
  placeholder,
  ariaLabel,
  hourCycle,
  hint,
  disabled = false,
  error,
  className = '',
}: Readonly<TimeFieldProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const generatedId = useId()
  const { profile } = useProfile()
  const resolvedProfileHourCycle = resolveHourCycle(profile?.uses24HourClock, locale)
  const resolvedHourCycle = hourCycle ?? resolvedProfileHourCycle
  const resolvedLabel = label ?? ariaLabel ?? placeholder ?? t('common.selectTime')
  const inputId = id ?? generatedId
  const descriptionId = useId()
  const presentedValue = presentTimeFieldValue(value, resolvedHourCycle)
  const [inputDraft, setInputDraft] = useState<{ text: string; hourCycle: 'h23' | 'h12' } | null>(null)
  const previousHourCycle = useRef(resolvedHourCycle)
  const pendingCommit = useRef(false)
  if (inputDraft && inputDraft.hourCycle !== resolvedHourCycle) {
    const reconciledDraft = reconcileTimeFieldInput(inputDraft.text, inputDraft.hourCycle, resolvedHourCycle)
    setInputDraft({ text: reconciledDraft.draft, hourCycle: resolvedHourCycle })
  }
  const inputValue = inputDraft?.text ?? presentedValue

  useEffect(() => {
    if (previousHourCycle.current === resolvedHourCycle) return
    previousHourCycle.current = resolvedHourCycle
    const parsed = parseTypedTimeFieldValue(inputValue, resolvedHourCycle)
    if (!disabled && !commitOnBlur && parsed && parsed !== value) onChange(parsed)
  }, [resolvedHourCycle, inputValue, value, onChange, disabled, commitOnBlur])
  const [open, setOpen] = useState(false)
  const [pickerDraft, setPickerDraft] = useState({ hour24: 9, minute: 0 })
  const { sheetRef, closeSheet } = useSheetHost()

  const canClear = !disabled && value.length > 0 && onClear != null
  const { hour12, period } = to12Hour(pickerDraft.hour24)

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const change = changeTimeFieldInput(event.target.value, inputValue, resolvedHourCycle)
    setInputDraft({ text: change.draft, hourCycle: resolvedHourCycle })
    pendingCommit.current = true
    onTyping?.()
    if (change.clear) {
      if (!commitTypedClearOnBlur) onClear?.()
      return
    }
    if (!commitOnBlur && change.parsed) onChange(change.parsed)
  }

  function finishTyping() {
    const parsed = parseTypedTimeFieldValue(inputValue, resolvedHourCycle)
    if (!disabled && commitOnBlur && pendingCommit.current && parsed) onChange(parsed)
    pendingCommit.current = false
    if (!disabled && commitTypedClearOnBlur && inputDraft?.text === '') onClear?.()
    setInputDraft(null)
  }

  function openPicker() {
    const now = new Date()
    setPickerDraft(initialTimeFieldPickerDraft(value, now))
    setOpen(true)
  }

  function applyDraft() {
    closeSheet(() => {
      setOpen(false)
      pendingCommit.current = false
      setInputDraft(null)
      onChange(commitTimeFieldPickerDraft(pickerDraft))
    })
  }

  return (
    <div className={`flex w-full flex-col gap-2 ${className}`} data-error={error ? '' : undefined}>
      <TimeEntry
        canClear={canClear}
        clearLabel={t('common.clear')}
        descriptionId={descriptionId}
        disabled={disabled}
        error={error}
        hint={hint}
        inputId={inputId}
        inputValue={inputValue}
        label={resolvedLabel}
        onBlur={finishTyping}
        onSubmit={commitOnBlur ? finishTyping : undefined}
        onChange={handleChange}
        onClear={onClear}
        onFocus={() => setInputDraft({ text: presentedValue, hourCycle: resolvedHourCycle })}
        onOpenPicker={openPicker}
        open={open}
        placeholder={placeholder}
        proposed={proposed}
        selectTimeLabel={t('common.selectTime')}
        usesNumericKeyboard={resolvedHourCycle === 'h23'}
      />
      {open ? (
        <Sheet
          ref={sheetRef}
          boundedBody
          open
          title={t('common.selectTime')}
          onClose={() => setOpen(false)}
          actions={<PillButton size="sm" onClick={applyDraft}>{t('common.done')}</PillButton>}
        >
          <div className="flex min-h-[var(--touch-min)] shrink gap-1" style={{ height: 220 }}>
            <TimeColumn
              values={resolvedHourCycle === 'h23' ? HOURS_24 : HOURS_12}
              selected={resolvedHourCycle === 'h23' ? pickerDraft.hour24 : hour12}
              formatValue={(option) => padTimePart(Number(option))}
              label={t('common.hours')}
              onSelect={(option) =>
                setPickerDraft((current) => selectTimeFieldHour(current, Number(option), resolvedHourCycle))
              }
            />
            <TimeColumn
              values={MINUTES}
              selected={pickerDraft.minute}
              formatValue={(option) => padTimePart(Number(option))}
              label={t('common.minutes')}
              onSelect={(option) => setPickerDraft((current) => selectTimeFieldMinute(current, Number(option)))}
            />
            {resolvedHourCycle === 'h23' ? null : (
              <TimeColumn
                values={DAY_PERIODS}
                selected={period}
                formatValue={String}
                label={t('common.amPm')}
                onSelect={(option) =>
                  setPickerDraft((current) => selectTimeFieldPeriod(current, option as DayPeriod))
                }
              />
            )}
          </div>
        </Sheet>
      ) : null}
    </div>
  )
}
