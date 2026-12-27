import type { ReactNode } from 'react'
import { StyleSheet, Text } from 'react-native'
import type { ToolPillProps } from '@orbit/shared/contracts/kit'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { SIZES } from './sizes'

/** An action of a screen that is not its main one: a 44 high pill with an icon and a word. */
export function ToolPill({ icon: Drawn, trailing, onPress, disabled, name, expanded, proposed, hint, children }: Readonly<ToolPillProps & { children: ReactNode }>) {
  const tokens = usePaperTokens()
  return (
    <Press accessibilityRole="button" accessibilityLabel={name ?? (typeof children === 'string' ? children : undefined)} accessibilityHint={hint} accessibilityState={disabled || expanded !== undefined ? { ...(disabled ? { disabled: true } : {}), ...(expanded === undefined ? {} : { expanded }) } : undefined} disabled={disabled} onPress={onPress} style={[styles.tool, { backgroundColor: expanded ? tokens.fg1 : tokens.bgElev2 }, disabled ? styles.disabled : null]}>
      {Drawn ? <Drawn size={20} strokeWidth={1.8} color={expanded ? tokens.bg : tokens.fg1} /> : null}
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.pill, { color: expanded ? tokens.bg : proposed ? tokens.fg3 : tokens.fg1 }]}>{children}</Text>
      {trailing}
    </Press>
  )
}

const styles = StyleSheet.create({
  tool: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', gap: 8, minWidth: 44, minHeight: SIZES.answer.height, maxWidth: '100%', paddingVertical: 4, paddingHorizontal: SIZES.answer.side, borderRadius: SIZES.answer.height / 2 },
  disabled: { opacity: 0.4 },
})
