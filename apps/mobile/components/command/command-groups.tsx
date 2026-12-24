import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { getDestinationIcon } from '@/components/navigation/destination-icon'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { getDestinationForCommand, searchCommands, type SearchCommandId } from '@orbit/shared/utils'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { Check, Plus, SkipForward } from '@/components/ui/icons'

const ACTION_ICONS = { create: Plus, log: Check, skip: SkipForward }
const GROUP_KEYS = { create: 'command.groups.create', actions: 'command.groups.actions', destinations: 'command.groups.destinations' } as const

export function CommandGroups({ query, onSelect, hideCreate = false }: Readonly<{ hideCreate?: boolean; query: string; onSelect: (id: SearchCommandId) => void }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const commands = searchCommands(query, null, t).filter((command) => !hideCreate || command.id !== 'create')
  return (['actions', 'destinations'] as const).map((group) => {
    const entries = commands.filter((command) => command.group === group || (group === 'actions' && command.group === 'create'))
    if (!entries.length) return null
    return <View key={group} style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: tokens.fg3 }]}>{t(GROUP_KEYS[group])}</Text>
      {entries.map((entry) => { const destination = getDestinationForCommand(entry.id); const Icon = destination ? getDestinationIcon(destination) : ACTION_ICONS[entry.id as keyof typeof ACTION_ICONS]; return <MotionPressable static key={entry.id} role="button" accessibilityRole="button" onPress={() => onSelect(entry.id)} style={({ pressed }) => [styles.row, { backgroundColor: pressed ? tokens.bgHover : 'transparent' }]}><Icon size={20} color={tokens.fg3} /><Text style={[styles.label, { color: tokens.fg1 }]}>{t(entry.label)}</Text></MotionPressable> })}
    </View>
  })
}

const styles = StyleSheet.create({
  group: { gap: 4 }, heading: { fontFamily: 'Geist_400Regular', fontSize: 13, paddingTop: SPACING.s16, paddingBottom: SPACING.s4 },
  row: { minHeight: TOUCH_TARGET_MIN, paddingVertical: SPACING.s8, gap: 12, flexDirection: 'row', alignItems: 'center', borderRadius: 12, overflow: 'hidden' },
  label: { flexShrink: 1, fontFamily: 'Geist_400Regular', fontSize: 17 },
})
