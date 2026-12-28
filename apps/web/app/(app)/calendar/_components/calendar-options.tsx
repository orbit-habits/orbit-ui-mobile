"use client"

import { useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import * as Menu from '@/components/ui/dropdown-menu'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Switch } from '@/components/ui/switch'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { MoreVertical } from '@/components/ui/icons'
import { useUIStore } from '@/stores/ui-store'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { CalendarLegend } from './calendar-shell'

interface CalendarOptionsProps {
  onGoogleCalendar?: () => void
  onPickMonth: () => void
}

/** The tool of the top line: the options of the calendar. A window shows a menu, a phone shows a sheet. The sheet holds the theme too, because only a wide window has the side column with its theme button. */
export function CalendarOptions({ onGoogleCalendar, onPickMonth }: Readonly<CalendarOptionsProps>) {
  const menuId = useId()
  const t = useTranslations()
  const wide = useIsWideDesktop()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const { sheetRef } = useSheetHost()
  const { sheetRef: optionsSheetRef, closeSheet: closeOptionsSheet } = useSheetHost()
  const { currentTheme, toggleTheme } = useColorScheme()
  const checked = useUIStore((state) => state.calendarShowRecurring)
  const setChecked = useUIStore((state) => state.setCalendarShowRecurring)
  const choose = (id: string) => {
    if (id === 'recurring') setChecked(!checked)
    else if (id === 'google') onGoogleCalendar?.()
    else if (id === 'month') onPickMonth()
    else if (id === 'theme') toggleTheme()
    else setLegendOpen(true)
  }
  const closeAndChoose = (id: string) => closeOptionsSheet(() => { setMenuOpen(false); choose(id) })
  const themeLabel = t(currentTheme === 'dark' ? 'settings.theme.switchToLight' : 'settings.theme.switchToDark')
  return <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
    <Menu.Trigger asChild>
      <button ref={anchorRef} type="button" className="k-ib" aria-label={t('calendar.options')} aria-haspopup={wide ? 'menu' : 'dialog'} aria-expanded={menuOpen} aria-controls={menuId}><MoreVertical size={20} strokeWidth={2} aria-hidden="true" /></button>
    </Menu.Trigger>
    {wide ? <Menu.Content id={menuId} presentation="anchored" title={t('calendar.options')}
      items={[{ id: 'recurring', label: t('calendar.showRecurringShort'), checked }, { id: 'month', label: t('calendar.monthPicker') }, { id: 'legend', label: t('calendar.legendTitle') }, { id: 'google', label: t('calendar.calendars.title'), disabled: !onGoogleCalendar }]}
      onSelect={choose} /> : menuOpen ? <Sheet ref={optionsSheetRef} open title={t('common.options')} onClose={() => { setMenuOpen(false); anchorRef.current?.focus() }}>
      <div id={menuId}>
        <SettingsGroup>
          <Switch label={t('calendar.showRecurringShort')} checked={checked} onChange={setChecked} />
          {/* eslint-disable-next-line local/max-button-words -- the redesign names this row Month and year */}
          <ListRow textMode="label" title={t('calendar.monthPicker')} onClick={() => closeAndChoose('month')} />
          <ListRow textMode="label" title={t('calendar.legendTitle')} onClick={() => closeAndChoose('legend')} />
          <ListRow textMode="label" title={t('calendar.calendars.title')} disabled={!onGoogleCalendar} onClick={() => closeAndChoose('google')} />
          <ListRow textMode="label" title={themeLabel} onClick={() => closeAndChoose('theme')} />
        </SettingsGroup>
      </div>
    </Sheet> : null}
    {legendOpen ? <Sheet ref={sheetRef} open title={t('calendar.legendQuestion')} onClose={() => setLegendOpen(false)}>
      <CalendarLegend loggableLabel={t('calendar.legend.loggable')} fullLabel={t('calendar.legend.full')} partialLabel={t('calendar.legend.partial')} noneLabel={t('calendar.legend.none')} />
    </Sheet> : null}
  </Menu.Root>
}
