import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import type { SegmentedControlOption, SegmentedControlProps } from '@orbit/shared/contracts/navigation'
import * as Primitive from '@rn-primitives/radio-group'
import { useState } from 'react'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'
import { usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import * as Menu from './dropdown-menu'
import { ChevronDown } from './icons'
import { SelectionFocusProvider, useSelectionFocusItem } from './selection-focus'

const NARROW_SIZE = 17
const TIGHT_SIZE = 15
const GAPS = { large: SIZES.views.gap, small: SIZES.views.gapSmall, tight: SIZES.views.gapTight } as const

type Fit = keyof typeof GAPS | 'menu'

function reachOf(width: number | undefined, gap: number): number {
  const missing = width === undefined ? 0 : (TOUCH_TARGET_MIN - width) / 2
  return Math.max(SIZES.views.gapTight / 2, Math.min(gap, missing))
}

function fitOf(widths: readonly number[], room: number, wideSize: number): Fit {
  const wide = widths.reduce((sum, width) => sum + width, 0)
  const fits = (size: number, gap: number) => wide * (size / wideSize) + (widths.length - 1) * gap <= room
  if (fits(wideSize, GAPS.large)) return 'large'
  if (fits(NARROW_SIZE, GAPS.small)) return 'small'
  return fits(TIGHT_SIZE, GAPS.tight) ? 'tight' : 'menu'
}

function ViewWord<TValue extends string>({ option, selected, disabled, look, reach, onChange }: Readonly<{
  option: SegmentedControlOption<TValue>
  selected: boolean
  disabled: boolean
  look: TextStyle
  reach: number
  onChange: (value: TValue) => void
}>) {
  const tokens = usePaperTokens()
  const { elementRef, onFocus, focusable } = useSelectionFocusItem({
    disabled,
    onSelect: () => { if (!disabled && !selected) onChange(option.value) },
    selected,
  })
  return (
    <Primitive.Item value={option.value} disabled={disabled} asChild>
      <Press hitSlop={{ left: reach, right: reach }} onFocus={onFocus} focusable={focusable} ref={elementRef} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }} disabled={disabled}
        testID={`segment-${option.value}-${selected ? 'selected' : 'unselected'}-${disabled ? 'disabled' : 'enabled'}`} style={[styles.option, disabled ? styles.disabled : null]}>
        <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[look, { color: selected ? tokens.fg1 : tokens.fg3 }]}>{option.label}</Text>
      </Press>
    </Primitive.Item>
  )
}

/** The views of a place, as words in one line. They get smaller, and then fold into a menu, when the line has no room. */
export function SegmentedControl<TValue extends string>({ options, value, onChange, label, disabled = false }: Readonly<SegmentedControlProps<TValue>>) {
  const tokens = usePaperTokens()
  const { small, fontScale } = useScreen()
  const signature = JSON.stringify([Math.min(fontScale, KIT_FONT_SCALE), small, options.map((option) => option.label)])
  const [measurement, setMeasurement] = useState<{ signature: string; widths: Record<string, number> }>({ signature, widths: {} })
  if (measurement.signature !== signature) setMeasurement({ signature, widths: {} })
  const [room, setRoom] = useState(0)
  const wide = small ? styles.wideSmall : kitType.view
  const widths = measurement.signature === signature ? options.map((option) => measurement.widths[option.label]) : []
  const ready = room > 0 && widths.length > 0 && widths.every((width) => width !== undefined)
  const fit = ready ? fitOf(widths, room, wide.fontSize) : 'large'
  const look = { large: wide, small: styles.narrow, tight: styles.tight, menu: styles.narrow }[fit]
  const scale = look.fontSize / wide.fontSize
  const selected = options.find((option) => option.value === value)!
  const select = (next: string) => {
    const option = options.find((candidate) => candidate.value === next && !candidate.disabled)
    if (option && !disabled && option.value !== value) onChange(option.value)
  }
  return (
    <View testID="segment-frame" onLayout={(event) => setRoom(event.nativeEvent.layout.width)} style={styles.frame}>
      <View testID="segment-measurements" key={signature} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.measure}>
        {options.map((option) => <Text key={option.value} testID="segment-measure" maxFontSizeMultiplier={KIT_FONT_SCALE} style={[wide, styles.measureWord]}
          onTextLayout={(event) => {
            const width = Math.ceil(Math.max(...event.nativeEvent.lines.map((line) => line.width)))
            setMeasurement((previous) => previous.signature !== signature || previous.widths[option.label] === width ? previous : { signature, widths: { ...previous.widths, [option.label]: width } })
          }}>{option.label}</Text>)}
      </View>
      {fit === 'menu' ? (
        <Menu.Root>
          <Menu.Trigger asChild disabled={disabled}>
            <Press accessibilityRole="button" accessibilityLabel={`${label}: ${selected.label}`} disabled={disabled} testID="segmented-trigger" style={[styles.trigger, disabled ? styles.disabled : null]}>
              <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[styles.narrow, { color: tokens.fg1 }]}>{selected.label}</Text><ChevronDown size={20} color={tokens.fg1} accessible={false} />
            </Press>
          </Menu.Trigger>
          <Menu.Content title={label} align="start" items={options.map((option) => ({ id: option.value, label: option.label, checked: option.value === value, disabled: disabled || option.disabled }))} onSelect={select} />
        </Menu.Root>
      ) : (
        <SelectionFocusProvider>
          <Primitive.Root disabled={disabled} value={value} onValueChange={select} accessibilityRole="radiogroup" accessibilityLabel={label} accessibilityState={{ disabled }}
            testID={`segmented-control-${disabled ? 'disabled' : 'enabled'}`} style={[styles.group, { columnGap: GAPS[fit] }]}>
            {options.map((option) => <ViewWord key={option.value} option={option} selected={option.value === value} disabled={disabled || Boolean(option.disabled)} look={look} reach={reachOf(ready ? measurement.widths[option.label]! * scale : undefined, GAPS[fit])} onChange={onChange} />)}
          </Primitive.Root>
        </SelectionFocusProvider>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  frame: { alignSelf: 'stretch', width: '100%', maxWidth: '100%' },
  measure: { position: 'absolute', left: 0, top: 0, flexDirection: 'row', opacity: 0, height: 0, overflow: 'hidden' },
  measureWord: { flexShrink: 0 },
  trigger: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, minHeight: TOUCH_TARGET_MIN },
  group: { flexDirection: 'row', flexWrap: 'nowrap', maxWidth: '100%' },
  option: { minHeight: TOUCH_TARGET_MIN, justifyContent: 'center', flexShrink: 0 },
  disabled: { opacity: 0.4 },
  wideSmall: { ...kitType.view, fontSize: 20, lineHeight: 26, letterSpacing: -0.7 },
  narrow: { ...kitType.view, fontSize: NARROW_SIZE, lineHeight: 22, letterSpacing: -0.42 },
  tight: { ...kitType.view, fontSize: TIGHT_SIZE, lineHeight: 20, letterSpacing: -0.52 },
})
