import { HABIT_ROW_DESCRIPTION_MIN_WIDTH, HABIT_ROW_META_TOKEN_GAP } from '@orbit/shared/utils'
import { PersonalText } from '@/components/ui/personal-text'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import Animated, { useAnimatedStyle, type AnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import { ListChecks } from '@/components/ui/icons'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { createTokensV2 } from '@/lib/theme'
import { styles } from './habit-row-styles'

const AnimatedText = Animated.createAnimatedComponent(Text)
const AnimatedView = Animated.createAnimatedComponent(View)

/** The press and hover state of a row body, and the metadata colour style that follows it on the UI thread. */
export interface HabitRowMetaFeedback {
  pressed: SharedValue<boolean>
  hovered: boolean
  textStyle: AnimatedStyle<TextStyle>
}

export type HabitRowMetaPart =
  | string
  | { kind: 'overdue' }
  | { kind: 'bad' }
  | { kind: 'future'; label: string }
  | { kind: 'date-status'; label: string }
  | { kind: 'type'; label: string }
  | { kind: 'next'; label: string }
  | { kind: 'checklist'; label: string; done: number; total: number }

interface HabitRowContentProps {
  habit: NormalizedHabit
  titleSize: 'md' | 'sm'
  titleTone: 'fg1' | 'fg2' | 'fg3'
  tintTitle?: boolean
  struck?: boolean
  description?: string
  expanded?: boolean
  fullTitle?: boolean
  largeText?: boolean
  metaFeedback: HabitRowMetaFeedback
  visibleMetaParts: HabitRowMetaPart[]
  tokens: ReturnType<typeof createTokensV2>
  metaOnSupportingLine?: boolean
  onContentWidth?: (width: number) => void
  onTokenWidth?: (key: string, width: number) => void
}

export function HabitRowContent({
  habit,
  titleSize,
  titleTone,
  tintTitle = false,
  struck = false,
  description,
  expanded = false,
  fullTitle = false,
  largeText = false,
  metaFeedback,
  visibleMetaParts,
  tokens,
  metaOnSupportingLine = false,
  onContentWidth,
  onTokenWidth,
}: Readonly<HabitRowContentProps>) {
  return (
    <View testID="habit-row-title-block" onLayout={(event) => onContentWidth?.(event.nativeEvent.layout.width)} style={styles.titleBlock}>
      <PersonalText expanded={expanded} unclamped={fullTitle} size={titleSize} weight={500} leading="readable" tone={titleTone} struck={struck} pressTint={tintTitle ? metaFeedback.textStyle : undefined}>
        {habit.title}
      </PersonalText>

      {metaOnSupportingLine ? null : <HabitRowMetaStrip visibleMetaParts={visibleMetaParts} description={description} metaFeedback={metaFeedback} tokens={tokens} largeText={largeText} onTokenWidth={onTokenWidth} />}
    </View>
  )
}

function habitRowMetaPartName(part: HabitRowMetaPart): string {
  if (typeof part === 'string') return part
  return 'label' in part ? part.label : part.kind
}

export function habitRowMetaPartKey(part: HabitRowMetaPart, index: number): string {
  return `${index}:${habitRowMetaPartName(part)}`
}

/** The one quiet line of a row: its facts, then its description, which ends in an ellipsis. It wraps only at a large text size.
 *  Draws the visible tokens; each token reports its width under `habitRowMetaPartKey`, the key the row's fit hook builds from the same list. */
export function HabitRowMetaStrip({ visibleMetaParts, description, metaFeedback, tokens, largeText = false, supportingLine = false, onTokenWidth }: Readonly<{
  visibleMetaParts: HabitRowMetaPart[]
  description?: string
  metaFeedback: HabitRowMetaFeedback
  tokens: ReturnType<typeof createTokensV2>
  largeText?: boolean
  supportingLine?: boolean
  onTokenWidth?: (key: string, width: number) => void
}>) {
  const metaKeys = visibleMetaParts.map((part, index) => habitRowMetaPartKey(part, index))
  if (visibleMetaParts.length === 0 && !description) return null
  const cut = supportingLine && !largeText ? visibleMetaParts.map((part) => typeof part !== 'string' && part.kind === 'checklist').lastIndexOf(false) : -1
  return (
    <View testID="habit-row-meta" accessible={false} importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', flexWrap: largeText ? 'wrap' : 'nowrap', overflow: 'hidden', alignItems: 'center', gap: HABIT_ROW_META_TOKEN_GAP, minWidth: 0 }}>
      {visibleMetaParts.map((part, i) => <View key={metaKeys[i]} testID="habit-row-meta-token" onLayout={(event) => onTokenWidth?.(metaKeys[i]!, event.nativeEvent.layout.width)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }, largeText || i === cut ? { minWidth: 0, maxWidth: '100%', flexShrink: 1 } : undefined]}>
        <HabitRowMetaToken part={part} metaFeedback={metaFeedback} tokens={tokens} largeText={largeText} cut={i === cut} onWrap={() => onTokenWidth?.(metaKeys[i]!, Infinity)} />
        {i < visibleMetaParts.length - 1 || description ? <AnimatedText style={[styles.meta, metaFeedback.textStyle]}>·</AnimatedText> : null}
      </View>)}
      {description ? <AnimatedText testID="habit-row-description" accessible={false} numberOfLines={1} ellipsizeMode="tail"
        style={[styles.meta, { flexShrink: 1000, minWidth: HABIT_ROW_DESCRIPTION_MIN_WIDTH, maxWidth: '100%' }, metaFeedback.textStyle]}>{description}</AnimatedText> : null}
    </View>
  )
}

function ChecklistIcon({ metaFeedback, tokens, size }: Readonly<{
  metaFeedback: HabitRowMetaFeedback
  tokens: ReturnType<typeof createTokensV2>
  size: number
}>) {
  const { pressed, hovered } = metaFeedback
  const restStyle = useAnimatedStyle(() => ({ opacity: pressed.value || hovered ? 0 : 1 }))
  const litStyle = useAnimatedStyle(() => ({ opacity: pressed.value || hovered ? 1 : 0 }))
  return (
    <View>
      <AnimatedView style={restStyle}><ListChecks size={size} color={tokens.fg3} strokeWidth={1.5} accessible={false} /></AnimatedView>
      <AnimatedView style={[StyleSheet.absoluteFill, litStyle]}><ListChecks size={size} color={tokens.fg2} strokeWidth={1.5} accessible={false} /></AnimatedView>
    </View>
  )
}

function HabitRowMetaToken({ part, metaFeedback, tokens, largeText, cut, onWrap }: Readonly<{
  part: HabitRowMetaPart
  metaFeedback: HabitRowMetaFeedback
  tokens: ReturnType<typeof createTokensV2>
  largeText: boolean
  cut: boolean
  onWrap: () => void
}>) {
  const { t } = useTranslation()
  if (typeof part !== 'string' && part.kind === 'checklist') return (
    <View testID="habit-row-checklist" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <ChecklistIcon metaFeedback={metaFeedback} tokens={tokens} size={largeText ? 24 : 16} />
      <AnimatedText style={[styles.meta, metaFeedback.textStyle]}>{`${part.done}/${part.total}`}</AnimatedText>
    </View>
  )
  const kind = typeof part === 'string' ? undefined : part.kind
  const stateLabel = kind === 'overdue' ? t('habits.overdue') : t('habits.statusDot.bad')
  const label = typeof part === 'string' || 'label' in part ? habitRowMetaPartName(part) : stateLabel
  const stateColor = kind === 'overdue' ? tokens.statusOverdueText : tokens.fg2
  const stateWord = kind === 'overdue' || kind === 'bad'
  return <AnimatedText testID={kind === 'type' ? 'habit-row-type' : undefined}
    numberOfLines={cut ? 1 : undefined} ellipsizeMode={cut ? 'tail' : undefined}
    onTextLayout={(event) => { if (event.nativeEvent.lines.length > 1) onWrap() }}
    style={[styles.meta, stateWord ? { color: stateColor, fontFamily: 'Geist_500Medium' } : metaFeedback.textStyle, cut || largeText ? { minWidth: 0, flexShrink: 1 } : null]}>{label}</AnimatedText>
}
