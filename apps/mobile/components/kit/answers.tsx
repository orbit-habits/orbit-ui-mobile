import { useCallback } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { AnswerOption, AnswersProps } from '@orbit/shared/contracts/kit'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { useDeskRow } from './desk-rows'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'

function Answer({ option, index, total, on, multiple, large, onPress }: Readonly<{ option: AnswerOption; index: number; total: number; on: boolean; multiple: boolean; large: boolean; onPress: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('answer', index)
  const row = useDeskRow()
  const place = useCallback((node: View | null) => {
    if (!node) return
    const leave = [anchor(node), row?.(node)]
    return () => { for (const one of leave) one?.() }
  }, [anchor, row])
  return (
    <Press ref={place} collapsable={false} testID={`answer-${option.value}`} accessibilityRole={multiple ? 'checkbox' : 'radio'} accessibilityLabel={[option.label, option.hint].filter(Boolean).join(', ')}
      accessibilityState={{ checked: on, disabled: Boolean(option.disabled) }} aria-posinset={index + 1} aria-setsize={total} disabled={option.disabled} onPress={onPress}
      style={[styles.answer, { backgroundColor: on ? tokens.fg1 : tokens.bgElev2 }, option.hint ? styles.withHint : null, large ? styles.large : null, option.disabled ? styles.disabled : null]}>
      {option.swatch ? <View style={[styles.swatch, { backgroundColor: option.swatch }]} /> : null}
      {option.emoji ? <Text accessible={false} maxFontSizeMultiplier={KIT_FONT_SCALE} style={kitType.pill}>{option.emoji}</Text> : null}
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[large ? kitType.pillLarge : kitType.pill, large ? styles.word : null, { color: on ? tokens.bg : tokens.fg1 }]}>{option.label}</Text>
      {option.hint ? <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.note, styles.hint, large ? styles.hintBelow : null, { color: on ? tokens.bg : tokens.fg2 }]}>{option.hint}</Text> : null}
    </Press>
  )
}

/** Answers. Each one is a pill, and the chosen one is filled. */
export function Answers<Value extends string>({ label, options, value, multiple = false, large = false, onChange }: Readonly<AnswersProps<Value>>) {
  const chosen = (option: Value) => (Array.isArray(value) ? value.includes(option) : value === option)
  const answers = options.map((option, index) => <Answer key={option.value} option={option} index={index} total={options.length} on={chosen(option.value)} multiple={multiple} large={large} onPress={() => onChange(option.value)} />)
  const group = { accessibilityRole: multiple ? undefined : 'radiogroup', accessibilityLabel: label } as const
  return <View {...group} style={styles.answers}>{answers}</View>
}

const styles = StyleSheet.create({
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.answer.gap },
  answer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SIZES.answer.gap, minWidth: 44, minHeight: SIZES.answer.height, maxWidth: '100%', paddingVertical: 4, paddingHorizontal: SIZES.answer.side, borderRadius: SIZES.answer.height / 2 },
  large: { minHeight: SIZES.answer.heightLarge, paddingVertical: 8, paddingHorizontal: SIZES.answer.sideLarge, borderRadius: SIZES.answer.heightLarge / 2 },
  word: { flexShrink: 1 },
  withHint: { flexWrap: 'wrap', alignContent: 'center', justifyContent: 'flex-start', rowGap: 0, paddingVertical: 8 },
  hint: { flexShrink: 1 },
  hintBelow: { flexBasis: '100%' },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  disabled: { opacity: 0.4 },
})
