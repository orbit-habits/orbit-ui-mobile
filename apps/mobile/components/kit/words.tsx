import { StyleSheet, Text } from 'react-native'
import type { TextProps } from '@orbit/shared/contracts/kit'
import { kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { SIZES } from './sizes'

/** No line of a sentence holds one word alone at its end, as `text-wrap: pretty` does on the web. */
export const FULL_LINES = { textBreakStrategy: 'balanced', lineBreakStrategyIOS: 'push-out' } as const

/** The text of a screen, below its title. */
export function Lead({ children }: Readonly<TextProps>) {
  return <Text {...FULL_LINES} style={[kitType.lead, styles.lead, { color: usePaperTokens().fg2 }]}>{children}</Text>
}

/** A note of 13 points. */
export function Caption({ children }: Readonly<TextProps>) {
  return <Text {...FULL_LINES} style={[kitType.note, { color: usePaperTokens().fg3 }]}>{children}</Text>
}

/** The name of a part of a page. */
export function SectionHeading({ children }: Readonly<TextProps>) {
  return <Text {...FULL_LINES} accessibilityRole="header" style={[kitType.section, styles.section, { color: usePaperTokens().fg1 }]}>{children}</Text>
}

export function ErrorText({ children }: Readonly<TextProps>) {
  return <Text {...FULL_LINES} accessibilityRole="alert" accessibilityLiveRegion="polite" style={[kitType.note, styles.error, { color: usePaperTokens().statusBadText }]}>{children}</Text>
}

const styles = StyleSheet.create({
  lead: { maxWidth: 336 },
  section: { marginTop: SIZES.section.top, marginBottom: SIZES.section.bottom },
  error: { fontSize: 14, lineHeight: 20 },
})
