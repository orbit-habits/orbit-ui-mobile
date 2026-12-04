"use client"

import { useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import * as Menu from '@/components/ui/dropdown-menu'
import { CheckRow } from '@/components/ui/check-row'
import { ListRow } from '@/components/ui/list-row'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { ShellHeader } from '@/components/shell/shell-header'
import { useUIStore } from '@/stores/ui-store'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { CalendarLegend } from './calendar-shell'
import { CalendarOptionsButton, CalendarOptionsRow } from './calendar-options-row'

function CalendarOptionsContent({ onGoogleCalendar, guided }: Readonly<CalendarOptionsProps>) {
  const menuId = useId()
  const t = useTranslations()
  const wide = useIsWideDesktop()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const { sheetRef } = useSheetHost()
  const { sheetRef: optionsSheetRef, closeSheet: closeOptionsSheet } = useSheetHost()
  const checked = useUIStore((state) => state.calendarShowRecurring)
  const setChecked = useUIStore((state) => state.setCalendarShowRecurring)
  function selectOption(id: string) {
    if (id === 'recurring') setChecked(!checked)
    else if (id === 'google') onGoogleCalendar?.()
    else setLegendOpen(true)
  }
  function closeOptions(id: string) {
    closeOptionsSheet(() => { setMenuOpen(false); selectOption(id) })
  }
  return <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
    <CalendarOptionsRow>
      <Menu.Trigger asChild><CalendarOptionsButton ref={anchorRef} aria-label={t('calendar.options')} aria-haspopup={wide ? 'menu' : 'dialog'} aria-expanded={menuOpen} aria-controls={menuId} /></Menu.Trigger>
    </CalendarOptionsRow>
    {wide ? <Menu.Content id={menuId} presentation="anchored" title={t('calendar.options')}
      items={[{ id: 'recurring', label: t('calendar.showRecurring'), checked }, { id: 'google', label: t('calendar.googleCalendar'), disabled: !onGoogleCalendar }, { id: 'legend', label: t('calendar.legendTitle') }]}
      onSelect={selectOption} /> : menuOpen ? <Sheet ref={optionsSheetRef} open title={t('calendar.options')} onClose={() => { setMenuOpen(false); anchorRef.current?.focus() }}>
      <div id={menuId} className="grid gap-2">
        <CheckRow placement="column" label={t('calendar.showRecurring')} checked={checked} onChange={() => closeOptions('recurring')} />
        <ListRow placement="column" textMode="label" title={t('calendar.googleCalendar')} disabled={!onGoogleCalendar} onClick={() => closeOptions('google')} />
        <ListRow placement="column" textMode="label" title={t('calendar.legendTitle')} onClick={() => closeOptions('legend')} />
      </div>
    </Sheet> : null}
    {legendOpen ? <Sheet ref={sheetRef} open title={t(guided ? 'calendar.legendQuestion' : 'calendar.legendTitle')} onClose={() => setLegendOpen(false)}>
      <CalendarLegend loggableLabel={t('calendar.legend.loggable')} fullLabel={t('calendar.legend.full')} partialLabel={t('calendar.legend.partial')} noneLabel={t('calendar.legend.none')} />
    </Sheet> : null}
  </Menu.Root>
}

interface CalendarOptionsProps {
  onGoogleCalendar?: () => void
  guided?: boolean
}

export function CalendarOptions({ onGoogleCalendar, guided = false }: Readonly<CalendarOptionsProps>) {
  return <ShellHeader><CalendarOptionsContent onGoogleCalendar={onGoogleCalendar} guided={guided} /></ShellHeader>
}
