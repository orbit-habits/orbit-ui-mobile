import { Children, createContext, Fragment, isValidElement, useContext, useEffect, useEffectEvent, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { StyleSheet, Text, View, type TextProps, type TextStyle } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import type { SentenceProps, SentenceQuestionProps, SentenceWordProps } from '@orbit/shared/contracts/kit'
import { isShortValue, keepNumbersWhole, lineParts } from '@orbit/shared/utils'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { usePressValue } from '@/components/motion/press-value'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'
import { FULL_LINES } from './words'

const LONG_SENTENCE_WORDS = 3
const SPACE = 0.22
const UNDERLINE = 0.86
const STARTS_WITH_POINT = /^[.,;:?!]/

/** Tells the page where the word in change starts, in points of the scroller, and null when no word is in change. */
export const WordInViewContext = createContext<(top: number | null) => void>(() => {})

const WordLine = createContext<(top: number | null) => void>(() => {})

const SentenceType = createContext<TextStyle & { fontSize: number; lineHeight: number }>(kitType.sentence)

function flatten(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment ? flatten(child.props.children) : [child])
}

function countWords(children: readonly ReactNode[]): number {
  return children.filter((child) => isValidElement(child) && child.type === SentenceWord).length
}

/** One word after another in a row that wraps, so that each word that a person can change has its own touch area. */
export function Sentence({ children }: Readonly<SentenceProps>) {
  const { small } = useScreen()
  const anchor = useSceneAnchor('sentence')
  const showWord = useContext(WordInViewContext)
  const place = useRef<{ top: number; word: number | null }>({ top: 0, word: null })
  const tell = () => showWord(place.current.word === null ? null : place.current.top + place.current.word)
  const line = (word: number | null) => { place.current.word = word; tell() }
  const pieces = joinPoints(flatten(children))
  const type = !small ? kitType.sentence : countWords(pieces) >= LONG_SENTENCE_WORDS ? kitType.sentenceLong : kitType.sentenceSmall
  return (
    <SentenceType.Provider value={type}>
      <WordLine.Provider value={line}>
      <View ref={anchor} collapsable={false} testID="sentence" style={styles.sentence} onLayout={(event) => { place.current.top = event.nativeEvent.layout.y; tell() }}>
        {pieces.map((piece, index) => typeof piece === 'string' ? <PlainWords key={`${index}-${piece}`}>{piece}</PlainWords> : piece)}
      </View>
      </WordLine.Provider>
    </SentenceType.Provider>
  )
}

function joinPoints(pieces: readonly ReactNode[]): ReactNode[] {
  const joined: ReactNode[] = []
  for (const piece of pieces) {
    const text = typeof piece === 'number' ? String(piece) : piece
    const before = joined.at(-1)
    if (typeof text !== 'string' || !STARTS_WITH_POINT.test(text) || !isValidElement<SentenceWordProps>(before) || before.type !== SentenceWord) {
      joined.push(text)
      continue
    }
    const [point = '', ...rest] = lineParts(text)
    joined[joined.length - 1] = <SentenceWord {...before.props} key={before.key} end={`${before.props.end ?? ''}${point}`} />
    if (rest.length > 0) joined.push(rest.join(' '))
  }
  return joined
}

function PlainWords({ children }: Readonly<{ children: string }>) {
  const tokens = usePaperTokens()
  const type = useContext(SentenceType)
  return lineParts(keepNumbersWhole(children)).map((word, index) => (
    <Text key={index} maxFontSizeMultiplier={KIT_FONT_SCALE} accessible={index === 0} accessibilityElementsHidden={index > 0} importantForAccessibility={index === 0 ? 'yes' : 'no'}
      accessibilityLabel={index === 0 ? children.trim() : undefined} style={[type, { color: tokens.fg1, marginRight: type.fontSize * SPACE }]}>{word}</Text>
  ))
}

export function SentenceWord(props: Readonly<SentenceWordProps>): ReactElement {
  return props.active ? <WordInChange {...props} /> : <QuietWord {...props} />
}

function useLongestLine(text: string) {
  const [longest, setLongest] = useState({ text, width: 0 })
  const width = longest.text === text && longest.width > 0 ? longest.width : undefined
  const measure: TextProps['onTextLayout'] = (event) => {
    const { lines } = event.nativeEvent
    if (width === undefined && lines.length > 1) setLongest({ text, width: Math.ceil(Math.max(...lines.map((line) => line.width))) + 1 })
  }
  return { width, measure }
}

function WordInChange({ children, label, end, disabled = false, onPress }: Readonly<SentenceWordProps>) {
  const tokens = usePaperTokens()
  const type = useContext(SentenceType)
  const anchor = useSceneAnchor('word')
  const line = useContext(WordLine)
  const leave = useEffectEvent(() => line(null))
  useEffect(() => () => leave(), [])
  const words = keepNumbersWhole(children)
  const screen = useScreen()
  const { width, measure } = useLongestLine(`${screen.width} ${screen.fontScale} ${type.fontSize} ${words}`)
  const text = { ...type, lineHeight: Math.round(type.fontSize * 1.28) }
  return (
    <View onLayout={(event) => line(event.nativeEvent.layout.y)} style={[styles.tied, { marginRight: type.fontSize * SPACE }]}>
      <InsetFocusPressable ref={anchor} collapsable={false} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: true, disabled }} disabled={disabled} onPress={onPress}
        style={[styles.block, { backgroundColor: tokens.primary }]}>
        <Text maxFontSizeMultiplier={KIT_FONT_SCALE} onTextLayout={measure} style={[text, { color: tokens.fgOnPrimary, width }]}>{words}</Text>
      </InsetFocusPressable>
      {end ? <Text maxFontSizeMultiplier={KIT_FONT_SCALE} accessible={false} importantForAccessibility="no" style={[type, { color: tokens.fg1 }]}>{end}</Text> : null}
    </View>
  )
}

function readAsOne(first: boolean) {
  return { accessible: first, accessibilityElementsHidden: !first, importantForAccessibility: first ? 'yes' : 'no' } as const
}

function useLineEnds(count: number) {
  const tops = useRef<number[]>([])
  const [ends, setEnds] = useState('')
  const place = (index: number, top: number) => {
    tops.current[index] = top
    setEnds(tops.current.slice(0, count - 1).flatMap((own, at) => (own === tops.current[at + 1] ? [] : [at])).join(' '))
  }
  const endsLine = (index: number) => index === count - 1 || ends.split(' ').includes(String(index))
  return { place, endsLine }
}

type PaperTokens = ReturnType<typeof usePaperTokens>

function underlineOf(tokens: PaperTokens, offer: boolean) {
  const moment = tokens.title !== tokens.fg1
  if (offer) return { backgroundColor: tokens.hairlineStrong, opacity: 1 }
  return moment ? { backgroundColor: tokens.title, opacity: 1 } : { backgroundColor: tokens.primarySoft, opacity: 0.38 }
}

function quietColor(tokens: ReturnType<typeof usePaperTokens>, offer: boolean, disabled: boolean) {
  if (disabled) return tokens.fg1
  return offer ? tokens.fg3 : tokens.primarySoft
}

function QuietWord({ children, label, offer = false, end, disabled = false, onPress }: Readonly<SentenceWordProps>) {
  const tokens = usePaperTokens()
  const type = useContext(SentenceType)
  const press = usePressValue()
  const held = useAnimatedStyle(() => ({ opacity: press.pressed.value ? 0.5 : 1 }))
  const words = isShortValue(children) ? [children.trim()] : lineParts(keepNumbersWhole(children))
  const { place, endsLine } = useLineEnds(words.length)
  const space = type.fontSize * SPACE
  const tall = Math.max(0, (SIZES.answer.height - type.lineHeight) / 2)
  const color = quietColor(tokens, offer, disabled)
  return <>
    {words.map((word, index) => {
      const last = index === words.length - 1
      return (
        <View key={index} testID="sentence-word" onLayout={words.length > 1 ? (event) => place(index, event.nativeEvent.layout.y) : undefined} style={[styles.tied, { marginRight: space }]}>
          <InsetFocusPressable {...readAsOne(index === 0)} focusable={index === 0 && !disabled}
            accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: false, disabled }} disabled={disabled}
            hitSlop={{ top: tall, bottom: tall, left: index === 0 ? SIZES.sentence.reach : 0, right: last ? SIZES.sentence.reach : space }} onPressIn={press.onPressIn} onPressOut={press.onPressOut} onPress={onPress}>
            <Animated.View style={held}>
              <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[type, { color }]}>{word}</Text>
              {disabled ? null : <View style={[styles.line, { top: `${UNDERLINE * 100}%`, right: endsLine(index) ? 0 : -space }, underlineOf(tokens, offer)]} />}
            </Animated.View>
          </InsetFocusPressable>
          {last && end ? <Text maxFontSizeMultiplier={KIT_FONT_SCALE} accessible={false} importantForAccessibility="no" style={[type, { color: tokens.fg1 }]}>{end}</Text> : null}
        </View>
      )
    })}
  </>
}

/** The one question of now, on its own line. */
export function SentenceQuestion({ children }: Readonly<SentenceQuestionProps>) {
  const tokens = usePaperTokens()
  const type = useContext(SentenceType)
  return <Text {...FULL_LINES} maxFontSizeMultiplier={KIT_FONT_SCALE} accessibilityLiveRegion="polite" style={[type, styles.question, { color: tokens.title === tokens.fg1 ? tokens.primarySoft : tokens.title }]}>{children}</Text>
}

const styles = StyleSheet.create({
  sentence: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  tied: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  block: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingTop: SIZES.sentence.blockTop, paddingBottom: SIZES.sentence.blockBottom, paddingHorizontal: SIZES.sentence.blockSide, borderRadius: SIZES.sentence.blockRadius, overflow: 'hidden' },
  line: { position: 'absolute', left: 0, height: SIZES.sentence.line },
  question: { width: '100%' },
})
