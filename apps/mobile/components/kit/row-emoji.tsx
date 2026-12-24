import { StyleSheet, Text } from 'react-native'

/** The emoji at the start of a row. Its text box is wider than its place of 24, because Android cuts a glyph at the edge of its text box. */
export function RowEmoji({ children, small = false }: Readonly<{ children: string; small?: boolean }>) {
  return <Text accessible={false} importantForAccessibility="no" maxFontSizeMultiplier={1} style={[styles.emoji, small ? styles.small : null]}>{children}</Text>
}

const styles = StyleSheet.create({
  emoji: { width: 32, marginHorizontal: -4, fontSize: 20, lineHeight: 24, textAlign: 'center' },
  small: { fontSize: 16 },
})
