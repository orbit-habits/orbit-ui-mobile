import { SPACING } from '@orbit/shared/theme'
import { StyleSheet } from 'react-native'
import type { createTokensV2 } from '@/lib/theme'

export function createStyles(tokens: ReturnType<typeof createTokensV2>) {
  return StyleSheet.create({
    bellAction: { position: 'relative', alignSelf: 'center' },
    bellDisplay: {
      minWidth: 48, minHeight: 48, paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s4,
      flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center',
    },
    bellGlyph: { position: 'relative' },
    dot: { position: 'absolute', top: 0, right: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: tokens.fg1, borderWidth: 2, borderColor: tokens.bg },
  })
}
