/* eslint-disable local/max-button-words -- a row label holds the name of an item, not a command */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TopTool } from '@/components/kit/top-bar'
import { usePaperTokens, useSheetTokens } from '@/components/kit/paper'
import { ListRow } from '@/components/ui/list-row'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { MoreVertical } from '@/components/ui/icons'
import { useAppTheme } from '@/lib/use-app-theme'
import { useUIStore } from '@/stores/ui-store'
import { CalendarLegend } from './calendar-shell'

interface CalendarOptionsProps {
  onGoogleCalendar?: () => void
  onPickMonth: () => void
}

/** The tool of the top line: the options of the calendar in a sheet. */
export function CalendarOptions({ onGoogleCalendar, onPickMonth }: Readonly<CalendarOptionsProps>) {
  const { t } = useTranslation()
  const paper = usePaperTokens()
  const sheetTokens = useSheetTokens()
  const [menuOpen, setMenuOpen] = useState(false)
  const [legendOpen, setLegendOpen] = useState(false)
  const { sheetRef } = useSheetHost()
  const { sheetRef: optionsSheetRef, closeSheet: closeOptionsSheet } = useSheetHost()
  const checked = useUIStore((state) => state.calendarShowRecurring)
  const setChecked = useUIStore((state) => state.setCalendarShowRecurring)
  const { currentTheme, toggleTheme } = useAppTheme()
  const themeLabel = t(currentTheme === 'dark' ? 'settings.theme.switchToLight' : 'settings.theme.switchToDark')
  const closeAnd = (next: () => void) => closeOptionsSheet(() => { setMenuOpen(false); next() })
  return <>
    <TopTool label={t('calendar.options')} onPress={() => setMenuOpen(true)}><MoreVertical size={20} color={paper.fg2} strokeWidth={2} /></TopTool>
    {menuOpen ? <Sheet ref={optionsSheetRef} open title={t('common.options')} onClose={() => setMenuOpen(false)}>
      <ListRow textMode="label" title={t('calendar.showRecurringShort')} accessibilityLabel={t('calendar.showRecurringShort')} toggle={{ checked, onChange: setChecked }} />
      <ListRow textMode="label" title={t('calendar.monthPicker')} accessibilityLabel={t('calendar.monthPicker')} onClick={() => closeAnd(onPickMonth)} />
      <ListRow textMode="label" title={t('calendar.legendTitle')} accessibilityLabel={t('calendar.legendTitle')} onClick={() => closeAnd(() => setLegendOpen(true))} />
      <ListRow textMode="label" title={t('calendar.calendars.title')} accessibilityLabel={t('calendar.calendars.title')} disabled={!onGoogleCalendar} onClick={() => closeAnd(() => onGoogleCalendar?.())} />
      <ListRow textMode="label" title={themeLabel} accessibilityLabel={themeLabel} onClick={() => closeAnd(toggleTheme)} />
    </Sheet> : null}
    {legendOpen ? <Sheet ref={sheetRef} open title={t('calendar.legendQuestion')} onClose={() => setLegendOpen(false)}>
      <CalendarLegend loggableLabel={t('calendar.legend.loggable')} fullLabel={t('calendar.legend.full')} partialLabel={t('calendar.legend.partial')} noneLabel={t('calendar.legend.none')} tokens={sheetTokens} />
    </Sheet> : null}
  </>
}
