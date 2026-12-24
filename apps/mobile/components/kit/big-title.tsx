import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { BigTitleProps } from '@orbit/shared/contracts/kit'
import { fitTitle, plainTitle, TITLE_SIZE } from '@orbit/shared/utils'
import { KIT_FONT_SCALE, titleStyle } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { useSceneAnchor } from './scene-slot'
import { useScreen } from './use-screen'

const SMALL_TITLE = 0.9

function TitleLine({ text, index, size, color }: Readonly<{ text: string; index: number; size: number; color: string }>) {
  const anchor = useSceneAnchor('title-line', index)
  return <View ref={anchor} collapsable={false} style={styles.line}><Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[titleStyle(size), { color }]}>{text}</Text></View>
}

export function BigTitle({ children, max = TITLE_SIZE.max, plain = false }: Readonly<BigTitleProps>) {
  const tokens = usePaperTokens()
  const { width, left, right, small, fontScale } = useScreen()
  const [room, setRoom] = useState(width - left - right)
  const anchor = useSceneAnchor('title')
  const { lines, size } = fitTitle(children, { width: room / Math.min(fontScale, KIT_FONT_SCALE), max: small ? Math.round(max * SMALL_TITLE) : max })
  return (
    <View ref={anchor} collapsable={false} accessible accessibilityRole="header" accessibilityLabel={plainTitle(children)} style={styles.title}
      onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      {lines.map((line, index) => <TitleLine key={line} text={line} index={index} size={size} color={index === 0 || plain ? tokens.title : tokens.primarySoft} />)}
    </View>
  )
}

/** The name of a page that draws no title: a screen reader announces it as the heading, as the web does. */
export function PageName({ children }: Readonly<{ children?: string }>) {
  return children ? <Text accessibilityRole="header" style={styles.reader}>{children}</Text> : null
}

const styles = StyleSheet.create({
  reader: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  title: { alignSelf: 'stretch', alignItems: 'flex-start' },
  line: { maxWidth: '100%' },
})
