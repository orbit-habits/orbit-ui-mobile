import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { HabitCheck } from '@/components/kit/habit-check'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { ErrorText } from '@/components/kit/words'
import { X } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { useUIStore } from '@/stores/ui-store'
import { useSetupSteps } from './use-setup-steps'

/** The first steps as quiet rows, where the wheel of the day does not show them as moons: an account with no habit, and the lists. A press on an open step takes the person to it. */
export function FirstSteps({ onCreate, onLog }: Readonly<{ onCreate: () => void; onLog: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  const setup = useSetupSteps(true)
  if (!setup) return null
  const total = setup.items.length
  const go = { createHabit: onCreate, logHabit: onLog, tryAstra: () => useUIStore.getState().setAstraConversationOpen(true) }
  const note = [kitType.note, { color: tokens.fg3 }]
  return (
    <View testID="first-steps">
      <View style={styles.head}>
        <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} style={[note, styles.title]}>{t('today.setupChecklist.title')}</Text>
        <Text accessibilityLiveRegion="polite" numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} style={note}>{setup.done === total ? t('today.setupChecklist.complete') : t('today.setupChecklist.progress', { done: setup.done, total })}</Text>
        <Press accessibilityRole="button" accessibilityLabel={t('today.setupChecklist.dismiss')} onPress={setup.dismiss} style={styles.dismiss}><X size={16} strokeWidth={2} color={tokens.fg1} /></Press>
      </View>
      {setup.failed ? <ErrorText>{t('today.setupChecklist.dismissError')}</ErrorText> : null}
      {setup.items.map(({ key, done }) => {
        const name = t(`today.setupChecklist.items.${key}`)
        return (
          <Press key={key} pressScale={0.98} disabled={done} accessibilityRole={done ? 'text' : 'button'} accessibilityLabel={done ? `${name}, ${t('habits.statusDot.done')}` : name} onPress={go[key]} style={styles.row}>
            <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.mark}><HabitCheck checked={done} label={name} /></View>
            <Text numberOfLines={1} maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.row, styles.name, { color: done ? tokens.fg3 : tokens.fg1 }, done ? styles.done : null]}>{name}</Text>
          </Press>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  head: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1 },
  dismiss: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center' },
  mark: { marginLeft: -12 },
  name: { flex: 1 },
  done: { textDecorationLine: 'line-through' },
})
