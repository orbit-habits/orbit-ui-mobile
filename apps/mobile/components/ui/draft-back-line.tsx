import { StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Caption } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'

/** The line that tells a person that the words of an earlier visit came back, with the action that empties them. */
export function DraftBackLine({ onDiscard }: Readonly<{ onDiscard: () => void }>) {
  const { t } = useTranslation()
  return (
    <View testID="draft-back" accessibilityRole="summary" accessibilityLiveRegion="polite" style={styles.row}>
      <View style={styles.text}><Caption>{t('common.draftBack')}</Caption></View>
      <PillButton variant="ghost" size="sm" onPress={onDiscard}>{t('common.discard')}</PillButton>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  text: { flex: 1 },
})
