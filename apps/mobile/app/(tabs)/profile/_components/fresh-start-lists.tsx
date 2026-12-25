import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'

function Half({ title, items, out = false }: Readonly<{ title: string; items: string[]; out?: boolean }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <View style={styles.half}>
      <Text style={[styles.title, { color: out ? tokens.primaryText : tokens.fg3 }]}>{title}</Text>
      {items.map((item) => <Text key={item} style={[styles.item, { color: out ? tokens.fg3 : tokens.fg1 }, out ? styles.struck : null]}>{item}</Text>)}
    </View>
  )
}

/** What the fresh start deletes and what it keeps, as two plain lists, side by side where each line fits. */
export function FreshStartLists({ deletedItems, preservedItems }: Readonly<{ deletedItems: string[]; preservedItems: string[] }>) {
  const { t } = useTranslation()
  const beside = useWindowDimensions().width >= 640
  return (
    <View style={beside ? styles.row : styles.column}>
      <Half out title={t('profile.freshStart.willDelete')} items={deletedItems} />
      <Half title={t('profile.freshStart.willKeep')} items={preservedItems} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 24 },
  column: { gap: 24 },
  half: { flexGrow: 1, flexShrink: 1, gap: 8 },
  title: { fontFamily: 'Geist_500Medium', fontSize: 13 },
  struck: { textDecorationLine: 'line-through' },
  item: { fontFamily: 'Geist_400Regular', fontSize: 15, lineHeight: 22 },
})
