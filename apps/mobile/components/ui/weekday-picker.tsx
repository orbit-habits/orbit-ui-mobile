import type { HabitUnderstandingProps } from '@orbit/shared/utils'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { Press } from '@/components/kit/press'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

type WeekdayPickerProps = Pick<HabitUnderstandingProps, 'days' | 'daily' | 'dayOptions' | 'onToggleDay' | 'proposed' | 'scheduleLocked'> & { label: string }

function ChosenDay({ index, children }: Readonly<{ index: number; children: ReactNode }>) {
  const anchor = useSceneAnchor('week-day', index)
  return <View ref={anchor} collapsable={false} style={styles.cell}>{children}</View>
}

export function WeekdayPicker({ days, daily = false, dayOptions, onToggleDay, proposed = false, scheduleLocked = false, label }: Readonly<WeekdayPickerProps>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const chosen = dayOptions.filter((day) => daily || days.includes(day.value)).map((day) => day.value)
  return <View accessibilityLabel={label} style={styles.days}>
    {dayOptions.map((day) => {
      const selected = chosen.includes(day.value)
      const fill = proposed ? tokens.bgElev : tokens.fg1
      const ink = proposed ? tokens.fg1 : tokens.bg
      const face = <Press accessibilityRole="button" accessibilityLabel={day.accessibleLabel} accessibilityState={{ selected, ...(scheduleLocked ? { disabled: true } : {}) }} disabled={scheduleLocked} hitSlop={2}
        style={[styles.target, selected ? { backgroundColor: fill } : null, scheduleLocked ? styles.disabled : null]} onPress={() => onToggleDay(day.value)}>
        <Text maxFontSizeMultiplier={1.1} style={[styles.text, { color: selected ? ink : tokens.fg3 }]}>{t(`onboarding.flow.when.days.${day.value.toLowerCase()}`)}</Text>
      </Press>
      return selected ? <ChosenDay key={day.value} index={chosen.indexOf(day.value)}>{face}</ChosenDay> : <View key={day.value} style={styles.cell}>{face}</View>
    })}
  </View>
}

const styles = StyleSheet.create({
  days: { flexDirection: 'row', justifyContent: 'space-between', width: '100%', maxWidth: 420 },
  cell: { flexShrink: 1, width: 42 },
  target: { width: '100%', height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 23 },
  text: { fontFamily: 'Geist_500Medium', fontSize: 15 },
  disabled: { opacity: 0.4 },
})
