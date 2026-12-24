import { SPACING } from '@orbit/shared/theme'
import { StyleSheet } from 'react-native'
import type { createTokensV2 } from '@/lib/theme'

export type Tokens = ReturnType<typeof createTokensV2>

export const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  container: { flex: 1 },
  scrollContent: { paddingBottom: SPACING.s32 },
  widgetSheetContent: {
    gap: 16,
  },
  widgetHeading: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
  },
  widgetList: { gap: 12 },
  widgetStepRow: {
    flexDirection: 'row',
    gap: 12,
  },
  widgetStepNumber: {
    fontFamily: 'Geist_500Medium',
    fontSize: 16,
    lineHeight: 23,
    fontVariant: ['tabular-nums'],
  },
  widgetFeatureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  widgetItemText: {
    flex: 1,
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 23,
  },
})
