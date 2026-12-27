import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Press } from '@/components/kit/press'
import { SIZES } from '@/components/kit/sizes'
import { TopTool } from '@/components/kit/top-bar'
import { usePaperTokens } from '@/components/kit/paper'
import { X } from '@/components/ui/icons'
import { plural } from '@orbit/shared/utils/plural'
import { kitType } from '@/lib/theme'

/** The top of the page in select mode: cancel at the start, the count, and one control that selects or clears all. */
export function SelectTop({ count, allSelected, onClose, onSelectAll, onDeselectAll }: Readonly<{ count: number; allSelected: boolean; onClose: () => void; onSelectAll: () => void; onDeselectAll: () => void }>) {
  const { t } = useTranslation()
  const tokens = usePaperTokens()
  return (
    <View style={styles.pick}>
      <TopTool label={t('common.cancel')} onPress={onClose}><X size={24} strokeWidth={2} color={tokens.fg1} /></TopTool>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={[kitType.pickTitle, styles.pickCount, { color: tokens.fg1 }]}>{plural(t('common.selected', { n: count }), count)}</Text>
      <Press pressScale={0.94} accessibilityRole="button" onPress={allSelected ? onDeselectAll : onSelectAll} style={styles.pickAll}>
        <Text maxFontSizeMultiplier={1.3} style={[kitType.value, { color: tokens.fg2 }]}>{allSelected ? t('common.deselectAll') : t('common.selectAll')}</Text>
      </Press>
    </View>
  )
}

const styles = StyleSheet.create({
  pick: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: SIZES.top.side, gap: 8 },
  pickCount: { flex: 1 },
  pickAll: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
})
