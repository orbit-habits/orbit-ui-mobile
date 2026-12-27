import { useState, type ComponentProps, type Ref } from 'react'
import { ScrollView, StyleSheet, Text as NativeText, View, type TextProps, type TextStyle } from 'react-native'
import { useAnimatedStyle, type AnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { Text, typeStyle, type TextTone } from '@/components/ui/text'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export type PersonalTextTypography = Pick<ComponentProps<typeof Text>, 'role' | 'size' | 'weight' | 'tone' | 'leading' | 'underline' | 'struck'>

type PersonalTextProps = Omit<TextProps, 'children' | 'numberOfLines' | 'ellipsizeMode' | 'role' | 'style'> & PersonalTextTypography & {
  children: string
  lines?: 1 | 2
  expanded?: boolean
  unclamped?: boolean
  onClampedChange?: (clamped: boolean) => void
  accessibilityRef?: Ref<View>
  pressTint?: AnimatedStyle<TextStyle>
}

function wordLines(text: string, measuredLines: readonly string[]) {
  const boundaries = new Set<number>([0, text.length])
  let offset = 0
  for (const line of measuredLines.slice(0, -1)) {
    offset += line.length
    let boundary = offset
    while (boundary > 0 && !/\s/u.test(text[boundary - 1] ?? '') && !/\s/u.test(text[boundary] ?? '')) boundary--
    if (boundary > 0) boundaries.add(boundary)
    if (boundary < offset) {
      let wordEnd = offset
      while (wordEnd < text.length && !/\s/u.test(text[wordEnd] ?? '')) wordEnd++
      boundaries.add(wordEnd)
    }
  }
  const sorted = [...boundaries].sort((first, second) => first - second)
  return sorted.slice(1).map((end, index) => text.slice(sorted[index], end).trim()).filter(Boolean)
}

function lineShape(drawn: TextStyle, declared: boolean, leading: PersonalTextTypography['leading'], expanded: boolean, grows: boolean) {
  const minimumLineHeight = (drawn.fontSize ?? 14) * 1.4
  const readable = grows ? (drawn.lineHeight ?? 0) < minimumLineHeight : expanded && drawn.lineHeight === undefined
  if (declared) return { leading: readable ? 'readable' as const : leading, style: undefined }
  if (!expanded && !grows) return { leading, style: undefined }
  return { leading, style: { lineHeight: grows ? Math.max(drawn.lineHeight ?? 0, minimumLineHeight) : drawn.lineHeight ?? minimumLineHeight } }
}

export function PersonalText({ children, lines: lineLimit = 2, expanded = false, unclamped = false, onClampedChange, accessibilityRef, pressTint, role, size, weight, tone, leading, underline, struck, ...props }: Readonly<PersonalTextProps>) {
  const [measurement, setMeasurement] = useState<{ text: string; lines: string[] }>()
  const typography = { role, size, weight, tone, leading, underline, struck }
  const declared = [role, size, weight, leading].some((value) => value !== undefined)
  const drawn = declared ? typeStyle(typography) : {}
  const singleToken = !/\s/u.test(children.trim())
  const lines = measurement?.text === children ? measurement.lines : [children]
  const visible = lineShape(drawn, declared, leading, expanded, unclamped || lines.length >= 2)
  const visibleLines = expanded || unclamped ? lines : lines.length > 1 ? [lines[0], lines.slice(1).join(' ')] : lines
  const measure: TextProps['onTextLayout'] = (event) => {
    const nativeLines = event.nativeEvent.lines.map((line) => line.text)
    const nextLines = wordLines(children, nativeLines)
    let offset = 0
    const splitWord = nativeLines.slice(0, -1).some((line) => {
      offset += line.length
      return !/\s/u.test(children[offset - 1] ?? '') && !/\s/u.test(children[offset] ?? '')
    })
    onClampedChange?.(nativeLines.length > (singleToken ? 1 : lineLimit) || nextLines.length > lineLimit || splitWord)
    setMeasurement((current) => current?.text === children && current.lines.join('\n') === nextLines.join('\n') ? current : { text: children, lines: nextLines })
  }
  const measuringStyle = [declared ? typeStyle(typography) : null, styles.measurement]
  if ((singleToken || lineLimit === 1) && !expanded && onClampedChange) return <View ref={accessibilityRef} accessible accessibilityRole={props.accessibilityRole} accessibilityLabel={props.accessibilityLabel ?? children} style={styles.container}>
    <NativeText data-measure accessible={false} importantForAccessibility="no-hide-descendants" style={measuringStyle} onTextLayout={measure} textBreakStrategy="simple" android_hyphenationFrequency="none">{children}</NativeText>
    <Text {...typography} pressTint={pressTint} fit="user" accessibilityLabel={children} {...props} accessible={false}>{children}</Text>
  </View>
  if ((singleToken || lineLimit === 1) && !expanded) return <Text {...typography} pressTint={pressTint} fit="user" accessibilityLabel={children} {...props}>{children}</Text>
  return <View ref={accessibilityRef} testID={props.testID} style={styles.container} accessible accessibilityRole={props.accessibilityRole} accessibilityLanguage={props.accessibilityLanguage} accessibilityHint={props.accessibilityHint} accessibilityLabel={props.accessibilityLabel ?? children}>
    {!singleToken ? <NativeText {...props} data-measure accessible={false} importantForAccessibility="no-hide-descendants" style={measuringStyle} numberOfLines={undefined} ellipsizeMode="clip" textBreakStrategy="simple" android_hyphenationFrequency="none" onTextLayout={measure}>{children}</NativeText> : null}
    {visibleLines.map((line, index) => expanded
      ? <ScrollView key={index} horizontal><Text {...typography} pressTint={pressTint} leading={visible.leading} fit="user" {...props} accessible={false} legacyStyle={visible.style}>{line}</Text></ScrollView>
      : <Text {...typography} pressTint={pressTint} leading={visible.leading} fit="user" {...props} key={index} accessible={false} legacyStyle={visible.style}>{line}</Text>)}
  </View>
}

/** `PersonalText` that takes `downTone` while the shared press value is set, with no React render. */
export function PressTonedPersonalText({ press, downTone, ...props }: Readonly<PersonalTextProps & { press: SharedValue<boolean>; tone: TextTone; downTone: TextTone }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const rest = tokens[props.tone]
  const down = tokens[downTone]
  const tint = useAnimatedStyle(() => ({ color: press.value ? down : rest }))
  return <PersonalText {...props} pressTint={tint} />
}

const styles = StyleSheet.create({
  container: { minWidth: 0, width: '100%' },
  measurement: { position: 'absolute', width: '100%', opacity: 0, pointerEvents: 'none' },
})
