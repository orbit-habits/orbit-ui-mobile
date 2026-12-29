'use client'

import { useStore } from 'zustand'
import type { HabitViewSearchField } from '@orbit/shared/hooks'
import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { formatLocaleDayMonth, parseAPIDate } from '@orbit/shared/utils'
import { buildTodayHeaderMenuItems, selectTodayHeaderMenuItem } from '@orbit/shared/utils/today-header-menu'
import type { TodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import type { TodayDateNavBundle } from '@/app/(app)/use-today-navigation'
import type { ActiveView, TodayLayout } from '@orbit/shared/stores'
import { TopBar } from '@/components/kit/top-bar'
import { SegmentedControl } from '@/components/ui/segmented-control'
import * as Menu from '@/components/ui/dropdown-menu'
import { ChevronLeft, ChevronRight, List, MoreVertical, Planet, Search, X } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import { plural } from '@orbit/shared/utils/plural'
import { NotificationBell } from '@/components/navigation/notification-bell'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { useUIStore } from '@/stores/ui-store'
import { HABIT_FREQUENCY_FILTER_OPTIONS } from '@orbit/shared/utils/habit-frequency-filter'
import { clearHabitViewFrequency } from '@/hooks/use-habit-view-search'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'

/** The views of the page as words: Today, All and General. */
export function TodayViews({ value, onChange }: Readonly<{ value: ActiveView; onChange: (view: ActiveView) => void }>) {
  const t = useTranslations()
  return <SegmentedControl label={t('habits.viewsLabel')} value={value} onChange={onChange} options={[
    { value: 'today', label: t('habits.viewToday') },
    { value: 'all', label: t('habits.viewAll') },
    { value: 'general', label: t('habits.viewGeneral') },
  ]} />
}

export function TodayTop({ value, onChange, menu }: Readonly<{ value: ActiveView; onChange: (view: ActiveView) => void; menu?: Readonly<TodayDateControlProps> }>) {
  const t = useTranslations()
  return (
    <TopBar
      views={<TodayViews value={value} onChange={onChange} />}
      tools={<>
        <span className="contents lg:hidden">
          <Link href="/search" className="k-ib" aria-label={t('nav.search')} data-today-search=""><Search size={20} strokeWidth={2} aria-hidden="true" /></Link>
          <NotificationBell />
        </span>
        {menu ? <ListMenu {...menu} /> : null}
      </>}
    />
  )
}

/** The top of a selection: the way out, how many are chosen, and one word to choose all or none. */
export function SelectTop({ count, allSelected, onClose, onSelectAll, onDeselectAll }: Readonly<{ count: number; allSelected: boolean; onClose: () => void; onSelectAll: () => void; onDeselectAll: () => void }>) {
  const t = useTranslations()
  return (
    <TopBar
      views={<span className="-ms-3 flex items-center">
        <button type="button" className="k-ib" aria-label={t('common.cancel')} onClick={onClose}><X size={20} strokeWidth={2} aria-hidden="true" /></button>
        <b className="k-top-title k-pick-title" data-fit="label" role="status" aria-live="polite">{plural(t('common.selected', { n: count }), count)}</b>
      </span>}
      tools={<button type="button" className="k-quiet" onClick={allSelected ? onDeselectAll : onSelectAll}>{allSelected ? t('common.deselectAll') : t('common.selectAll')}</button>}
    />
  )
}

/** The day row while the day loads: the same line, held still, so that the page does not move when the habits come. */
/** The day row while the habits of `day` load. With no day it names today. */
export function TodayDayRowLoading({ day }: Readonly<{ day?: string | null }>) {
  'use no memo' // WHY: React Compiler would cache the date of the day, so it would not change at midnight. https://react.dev/reference/react-compiler/directives/use-no-memo
  const locale = useLocale()
  return (
    <div className="k-daytop lg:pointer-events-none lg:relative lg:z-[6] lg:-mt-12 lg:flex lg:h-12 lg:items-center lg:justify-end lg:pe-12 lg:ps-0" aria-hidden="true">
      <div className="k-when lg:m-0 lg:gap-3 lg:[&>b]:ml-6">
        <span className="k-ib"><ChevronLeft size={16} strokeWidth={2} aria-hidden="true" /></span>
        <span className="min-h-[44px] px-1 leading-[44px]">{formatLocaleDayMonth(day ? parseAPIDate(day) : new Date(), locale)}</span>
        <span className="k-ib"><ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></span>
        <b />
        <span className="k-ib"><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></span>
      </div>
    </div>
  )
}

export function TodayDayRow({ nav, done, total, menu }: Readonly<{
  nav: Readonly<TodayDateNavBundle>
  done: number
  total: number
  menu: Readonly<TodayDateControlProps>
}>) {
  const t = useTranslations()
  return (
    <div className="k-daytop lg:pointer-events-none lg:relative lg:z-[6] lg:-mt-12 lg:flex lg:h-12 lg:items-center lg:justify-end lg:pe-12 lg:ps-0" data-today-date-row="">
      <div className="k-when lg:pointer-events-auto lg:m-0 lg:gap-3 lg:[&>b]:ml-6">
        <button type="button" className="k-ib" aria-label={nav.previousLabel} onClick={nav.onGoToPreviousDay}><ChevronLeft size={16} strokeWidth={2} aria-hidden="true" /></button>
        <button type="button" data-today-date="" className="min-h-[44px] min-w-0 truncate px-1" aria-label={`${nav.dayName}, ${nav.numericDate}${nav.isTodaySelected ? '' : `, ${nav.goToTodayLabel}`}`} aria-disabled={nav.isTodaySelected} onClick={() => { if (!nav.isTodaySelected) nav.onGoToToday() }}>{nav.rowDate.weekday ? <span className="max-[374px]:hidden">{nav.rowDate.weekday}, </span> : null}{nav.rowDate.date}</button>
        <button type="button" className="k-ib" aria-label={nav.nextLabel} disabled={nav.nextDisabled} onClick={nav.onGoToNextDay}><ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></button>
        <b>{nav.isTomorrow ? nav.dayName : t('habits.rowProgress', { done, total })}</b>
        <ListMenu {...menu} />
      </div>
    </div>
  )
}

function TodayLayoutSwitch({ layout }: Readonly<{ layout: TodayLayout }>) {
  const t = useTranslations()
  const setTodayLayout = useUIStore((state) => state.setTodayLayout)
  const label = t(layout === 'orbit' ? 'today.layout.list' : 'today.layout.orbit')
  const Icon = layout === 'orbit' ? List : Planet
  return <button type="button" className="k-ib" aria-label={label} title={label} data-today-layout={layout} onClick={() => setTodayLayout(layout === 'orbit' ? 'list' : 'orbit')}><Icon size={20} strokeWidth={2} aria-hidden="true" /></button>
}

/** The field that filters the habits of the list in place. Each view of the list shows it at all times. On Today it ends with the switch of the view, which leaves while the field has text. */
export function ListFilter({ field, layout }: Readonly<{ field: HabitViewSearchField; layout?: TodayLayout }>) {
  const text = useStore(field.store, (state) => state.text)
  const focusRequest = useStore(field.store, (state) => state.focusRequest)
  const frequency = useUIStore((state) => state.activeFilters.frequencyUnit)
  const labelKey = frequency && HABIT_FREQUENCY_FILTER_OPTIONS.find((option) => option.value === frequency)?.labelKey
  const t = useTranslations()
  const label = labelKey && t(labelKey)
  return (
    <div className={`k-daytop k-list-filter${label ? ' flex-wrap' : ''}`} data-list-filter="">
      <div className={label ? 'min-w-0 flex-1 basis-[128px]' : 'min-w-0 flex-1'}>
        <Input label={t('habits.search.title')} hideLabel placeholder={t('habits.search.title')} value={text} focusRequest={focusRequest} onChange={field.changeText} onCancel={field.clear} autoComplete="off"
          trailing={text ? <button type="button" className="k-ib" aria-label={t('common.clear')} onClick={field.clear}><X size={16} strokeWidth={2} aria-hidden="true" /></button> : null} />
      </div>
      {label ? <button type="button" className="k-quiet inline-flex min-h-11 max-w-full items-center gap-2 px-2 text-[13px] text-[var(--fg-2)]" aria-label={t('habits.filter.clearNamed', { filter: label })} onClick={() => clearHabitViewFrequency(field)}>
        {label}<X size={16} strokeWidth={2} aria-hidden="true" />
      </button> : null}
      {layout && !text ? <TodayLayoutSwitch layout={layout} /> : null}
    </div>
  )
}

/** The filter field while the list loads: the same line, held still, with the room of the switch on Today. */
export function ListFilterLoading({ layout }: Readonly<{ layout?: TodayLayout }>) {
  const t = useTranslations()
  const Icon = layout === 'list' ? Planet : List
  return <div className="k-daytop k-list-filter" aria-hidden="true"><div className="k-field min-w-0 flex-1" style={{ minHeight: 48 }}><span className="text-[17px] leading-6 text-[var(--fg-3)]">{t('habits.search.title')}</span></div>{layout ? <span className="k-ib"><Icon size={20} strokeWidth={2} aria-hidden="true" /></span> : null}</div>
}

function ListMenu(props: Readonly<TodayDateControlProps>) {
  const t = useTranslations()
  const { currentTheme, toggleTheme } = useColorScheme()
  const wide = useIsWideDesktop()
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit)
  const setFilters = useUIStore((state) => state.setFilters)
  const [open, setOpen] = useState(false)
  const [frequency, setFrequency] = useState(false)
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  useResetOnTodayReset(() => setOpen(false))
  const dark = currentTheme === 'dark'
  const items = buildTodayHeaderMenuItems(props, frequency, frequencyUnit, t)
  // WHY: from 1024 wide the side column shows its own theme button at all times, so the menu leaves out the same choice. https://github.com/orbit-habits/orbit-tickets/issues/3208
  if (!frequency && !wide) items.push({ id: 'theme', label: t(dark ? 'settings.theme.switchToLight' : 'settings.theme.switchToDark') })
  return (
    <Menu.Root open={open} onOpenChange={(next) => { if (next) setFrequency(false); setOpen(next) }}>
      <Menu.Trigger asChild><button ref={anchor} type="button" className="k-ib" aria-label={props.moreLabel} aria-expanded={open} aria-controls={id}><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></button></Menu.Trigger>
      <Menu.Content key={frequency ? 'frequency' : 'options'} id={id} title={frequency ? t('habits.frequencyFilter') : props.moreLabel} shortTitle={frequency ? t('habits.frequencyFilter') : props.menuHeading} items={items}
        onSelect={(item) => {
          if (item === 'theme' && !frequency) { toggleTheme(); return }
          selectTodayHeaderMenuItem(item, frequency, frequencyUnit, {
            ...props, setFrequencyUnit: (value) => setFilters({ frequencyUnit: value }),
            openFrequencyMenu: () => { setFrequency(true); setOpen(true) },
          })
        }} />
    </Menu.Root>
  )
}
