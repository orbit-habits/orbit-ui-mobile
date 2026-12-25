import { PADDING, SPACING } from '@orbit/shared/theme'
import { StyleSheet } from "react-native"
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'

export function createStyles(margin: number) {
  return StyleSheet.create({
    safeArea: { flex: 1 },
    container: { flex: 1 },

    listFooter: {
      paddingTop: PADDING.sectionGap,
    },

    errorWrap: {
      paddingHorizontal: margin,
      paddingBottom: SPACING.s12,
    },
    emptyMonth: {
      alignItems: 'flex-start',
      gap: 12,
      paddingHorizontal: margin,
      paddingVertical: SPACING.s16,
    },
    emptyMonthText: {
      fontFamily: 'Geist_400Regular',
      fontSize: 16,
      lineHeight: 24,
    },
    errorCard: {
      alignItems: "center",
      gap: 12,
      paddingVertical: SPACING.s24,
      paddingHorizontal: margin,
      borderRadius: 18,
      ...insetHairlineRing,
    },
    errorText: {
      fontFamily: "Geist_400Regular",
      fontSize: 14,
      textAlign: "center",
    },

    sheetScroll: {
      flexGrow: 0,
      flexShrink: 1,
      marginBottom: -PADDING.sheetBottom,
    },
    sheetContent: {
      gap: 12,
      paddingBottom: PADDING.sheetBottom,
    },
  })
}
