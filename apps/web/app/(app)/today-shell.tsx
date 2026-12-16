'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { buildTodayHeaderMenuItems, selectTodayHeaderMenuItem, type TodayDateControlProps as SharedTodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { MoreVertical, ChevronLeft, ChevronRight, Search } from '@/components/ui/icons'
import * as Menu from '@/components/ui/dropdown-menu'
import { DestinationHeaderRow, HeaderAppearanceActions } from '@/components/navigation/root-notification-header'
import { ShellHeader } from '@/components/shell/shell-header'

const DATE_ICON_BUTTON_CLASS_NAME =
  'touch-target grid min-h-[48px] w-[48px] shrink-0 cursor-pointer place-items-center rounded-full text-[var(--fg-2)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] hover:bg-[var(--bg-hover)] active:enabled:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2'

export interface TodayDateControlProps extends SharedTodayDateControlProps {
  showDate?: boolean
  beforeDate?: ReactNode
  searchOpen?: boolean
  searchControlsId?: string
}

function TodayHeaderActions(props: Readonly<TodayDateControlProps>) {
  const t = useTranslations()
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit)
  const setFilters = useUIStore((state) => state.setFilters)
  const [menuOpen, setMenuOpen] = useState(false)
  const [frequencyMenu, setFrequencyMenu] = useState(false)
  const menuId = useId()
  const menuAnchorRef = useRef<HTMLButtonElement>(null)
  useResetOnTodayReset(() => setMenuOpen(false))
  function changeMenuOpen(nextOpen: boolean) {
    if (nextOpen) setFrequencyMenu(false)
    setMenuOpen(nextOpen)
  }
  return <Menu.Root open={menuOpen} onOpenChange={changeMenuOpen}><DestinationHeaderRow data-today-header-actions="" gap={8} className="flex-wrap">

    <div className="flex-1" />
    <div className="flex shrink-0 items-center gap-2">
      <button type="button" aria-label={props.searchLabel} aria-expanded={props.searchOpen} aria-controls={props.searchControlsId} onClick={props.onSearch}
        className={DATE_ICON_BUTTON_CLASS_NAME}><Search size={20} aria-hidden="true" /></button>
      <Menu.Trigger asChild><button ref={menuAnchorRef} type="button" aria-label={props.moreLabel} aria-expanded={menuOpen}
        aria-controls={menuId} className={DATE_ICON_BUTTON_CLASS_NAME}>
        <MoreVertical size={20} strokeWidth={2} aria-hidden="true" />
      </button></Menu.Trigger>
      <HeaderAppearanceActions />
    </div>
    <Menu.Content key={frequencyMenu ? 'frequency' : 'options'} id={menuId}
      title={frequencyMenu ? t('habits.frequencyFilter') : props.moreLabel}
      shortTitle={frequencyMenu ? t('common.options') : props.menuHeading}
      items={buildTodayHeaderMenuItems(props, frequencyMenu, frequencyUnit, t)}
      onSelect={(id) => selectTodayHeaderMenuItem(id, frequencyMenu, frequencyUnit, {
        ...props, setFrequencyUnit: (value) => setFilters({ frequencyUnit: value }),
        openFrequencyMenu: () => { setFrequencyMenu(true); setMenuOpen(true) },
      })} />
  </DestinationHeaderRow></Menu.Root>
}

export function TodayDateControl(props: Readonly<TodayDateControlProps>) {
  return <div>
    <ShellHeader><TodayHeaderActions {...props} /></ShellHeader>
    <div className="today-proactive-date-group flex min-w-0 flex-col">
      {props.beforeDate}
      {props.showDate !== false ? <div data-today-date-row="" className="@container flex min-h-[56px] items-center gap-[12px] px-4 py-1">
        <button type="button" aria-label={props.previousLabel} className={DATE_ICON_BUTTON_CLASS_NAME} onClick={props.onGoToPreviousDay}>
          <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-1 justify-center">
          <button data-today-date="" type="button" aria-label={`${props.dayName}, ${props.numericDate}${props.isTodaySelected ? '' : `, ${props.goToTodayLabel}`}`}
            aria-disabled={props.isTodaySelected} onClick={() => { if (!props.isTodaySelected) props.onGoToToday() }}
            className="orbit-today-date-return touch-target transition-none min-h-[48px] min-w-[48px] max-w-full rounded-[12px] px-2 py-1 text-center text-[var(--fg-1)] cursor-pointer aria-disabled:cursor-default hover:aria-[disabled=false]:bg-[var(--bg-hover)] active:aria-[disabled=false]:bg-[var(--bg-hover)] focus-visible:outline-2 focus-visible:-outline-offset-2">
            <p className="m-0 whitespace-nowrap font-display text-[1.375rem] font-medium tracking-[-0.02em] text-[var(--fg-1)]">
              {props.shortDayName ? <>
                <span className="@[15rem]:contents hidden">{props.dayName}</span>
                <span className="@[15rem]:hidden contents">{props.shortDayName}</span>
              </> : props.dayName}
            </p>
            <p className="m-0 font-mono text-xs tracking-[0.02em] tabular-nums text-[var(--fg-3)]">{props.numericDate}</p>
          </button>
        </div>
        <button type="button" aria-label={props.nextLabel} disabled={props.nextDisabled}
          className={`${DATE_ICON_BUTTON_CLASS_NAME} disabled:cursor-default disabled:opacity-50`} onClick={props.onGoToNextDay}>
          <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div> : null}
    </div>
  </div>
}
