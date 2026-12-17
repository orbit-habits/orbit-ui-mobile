import { SPACING } from '@orbit/shared/theme'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildTodayHeaderMenuItems, selectTodayHeaderMenuItem, type TodayDateControlProps as SharedTodayDateControlProps } from '@orbit/shared/utils/today-header-menu'
import { useUIStore } from '@/stores/ui-store'
import { useResetOnTodayReset } from '@/hooks/use-reset-on-today-reset'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { MoreVertical, ChevronLeft, ChevronRight, Search } from '@/components/ui/icons'
import * as Menu from '@/components/ui/dropdown-menu'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { DestinationHeaderRow, HeaderAppearanceActions } from '@/components/navigation/root-notification-header'
import { useShellHeaderSlot } from '@/components/shell/shell-header-slot'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

interface TodayDateControlProps extends SharedTodayDateControlProps {
  showDate?: boolean
  beforeDate?: ReactNode
  searchOpen?: boolean
}

function TodayHeaderActions(props: Readonly<TodayDateControlProps>) {
  const { t } = useTranslation()
  const frequencyUnit = useUIStore((state) => state.activeFilters.frequencyUnit)
  const setFilters = useUIStore((state) => state.setFilters)
  const [frequencyMenu, setFrequencyMenu] = useState(false)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const [menuOpen, setMenuOpen] = useState(false)
  useResetOnTodayReset(() => setMenuOpen(false))
  function changeMenuOpen(nextOpen: boolean) {
    if (nextOpen) setFrequencyMenu(false)
    setMenuOpen(nextOpen)
  }
  return <Menu.Root open={menuOpen} onOpenChange={changeMenuOpen}><DestinationHeaderRow testID="today-header-actions" gap={8} wrap>

    <View style={styles.spacer} />
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={props.searchLabel} accessibilityState={{ expanded: props.searchOpen }} onPress={props.onSearch}
        style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: tokens.bgHover }]}>
        <Search size={20} color={tokens.fg2} />
      </Pressable>
      <Menu.Trigger asChild>
        <Pressable accessibilityRole="button" accessibilityLabel={props.moreLabel}
          accessibilityState={{ expanded: menuOpen }}
          style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: tokens.bgHover }]}>
          <MoreVertical size={20} strokeWidth={2} color={tokens.fg2} />
        </Pressable>
      </Menu.Trigger>
      <HeaderAppearanceActions />
    </View>
    <Menu.Content key={frequencyMenu ? 'frequency' : 'options'}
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
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { width, fontScale } = useWindowDimensions()
  const [dateHovered, setDateHovered] = useState(false)
  const header = <TodayHeaderActions {...props} />
  const hosted = useShellHeaderSlot(props.headerActive ?? true, header)
  const dayName = width / fontScale < 240 ? props.shortDayName ?? props.dayName : props.dayName
  return <>
    {!hosted ? header : null}
    {props.beforeDate}
    {props.showDate !== false ? <View testID="today-date-row" style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={props.previousLabel} onPress={props.onGoToPreviousDay}
        style={({ pressed }) => [styles.iconButton, pressed && { backgroundColor: tokens.bgHover }]}>
        <ChevronLeft size={20} strokeWidth={2} color={tokens.fg2} />
      </Pressable>
      <View style={styles.dateSlot}>
        <InsetFocusPressable accessibilityRole="button"
          accessibilityLabel={`${props.dayName}, ${props.numericDate}${props.isTodaySelected ? '' : `, ${props.goToTodayLabel}`}`}
          accessibilityState={{ disabled: props.isTodaySelected }}
          onHoverIn={() => setDateHovered(true)} onHoverOut={() => setDateHovered(false)}
          onPress={() => { if (!props.isTodaySelected) props.onGoToToday() }}
          style={({ pressed }) => [styles.dateText, (pressed || dateHovered) && !props.isTodaySelected && { backgroundColor: tokens.bgHover }]}>
          {({ pressed }) => <>
            <Text style={[styles.dayName, { color: tokens.fg1 }]}>{dayName}</Text>
            <Text style={[styles.numericDate, { color: (pressed || dateHovered) && !props.isTodaySelected ? tokens.fg2 : tokens.fg3 }]}>{props.numericDate}</Text>
          </>}
        </InsetFocusPressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={props.nextLabel}
        accessibilityState={{ disabled: props.nextDisabled }} disabled={props.nextDisabled} onPress={props.onGoToNextDay}
        style={({ pressed }) => [styles.iconButton, pressed && !props.nextDisabled && { backgroundColor: tokens.bgHover }, props.nextDisabled && styles.disabled]}>
        <ChevronRight size={20} strokeWidth={2} color={tokens.fg2} />
      </Pressable>
    </View> : null}
  </>
}

const styles = StyleSheet.create({
  spacer: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 56, paddingVertical: SPACING.s4 },
  iconButton: { alignItems: 'center', borderRadius: 999, overflow: 'hidden', minHeight: 48, justifyContent: 'center', width: 48, flexShrink: 0 },
  dateSlot: { flex: 1, minWidth: 0, alignItems: 'center' },
  dateText: { minWidth: 48, minHeight: 48, paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s4, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', maxWidth: '100%', flexShrink: 1 },
  dayName: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 22, letterSpacing: -0.44, textAlign: 'center' },
  numericDate: { fontFamily: 'GeistMono_400Regular', fontSize: 12, letterSpacing: 0.24, fontVariant: ['tabular-nums'], textAlign: 'center' },
  disabled: { opacity: 0.5 },
})
