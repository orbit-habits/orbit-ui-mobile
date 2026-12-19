import { formatPreviewMeta, type PreviewItemTitleProps } from '@orbit/shared/chat'
import { usePreviewTitle } from '@/hooks/use-preview-title'
import { useLayoutEffect, useRef, useState } from 'react'
import type { SharedValue } from 'react-native-reanimated'
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native'
import { HabitRowLeading } from '@/components/habits/habit-row-leading'
import { Input } from '@/components/ui/input'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { PersonalText, PressTonedPersonalText } from '@/components/ui/personal-text'
import { Text as AppText } from '@/components/ui/text'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'

export function PreviewItemTitle(props: Readonly<PreviewItemTitleProps>) {
  const title = usePreviewTitle(props)
  const [interacting, setInteracting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const controlRef = useRef<View>(null)
  useLayoutEffect(() => {
    if (!title.editing && title.restoreFocus && controlRef.current) {
      controlRef.current.focus()
      AccessibilityInfo.sendAccessibilityEvent(controlRef.current, 'focus')
    }
  }, [title.editing, title.restoreFocus])
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const titleTone = (pressed: boolean) => {
    if (!props.proposed) return 'fg1' as const
    return pressed || interacting ? 'fg2' as const : 'fg3' as const
  }
  const titleText = (press: SharedValue<boolean>) => {
    const drawn = { expanded: !props.rename && expanded, size: 'sm', weight: 500, leading: 'readable', tone: titleTone(false), children: props.title } as const
    return props.proposed ? <PressTonedPersonalText {...drawn} press={press} downTone={titleTone(true)} /> : <PersonalText {...drawn} />
  }
  if (title.editing && props.rename) return <Input hideLabel autoFocus label={props.rename.label} value={title.draft} onChange={title.setDraft} onSubmit={() => void title.save(true)} onBlur={() => void title.save()} onCancel={title.cancel} disabled={props.rename.disabled} />
  return <InsetFocusPressable ref={controlRef} accessibilityRole="button" accessibilityLabel={props.title} accessibilityState={{ disabled: props.rename?.disabled, ...(!props.rename ? { expanded } : {}) }} disabled={props.rename?.disabled} onPress={props.rename ? title.start : () => setExpanded(!expanded)} onFocus={() => setInteracting(true)} onBlur={() => setInteracting(false)} onHoverIn={() => setInteracting(true)} onHoverOut={() => setInteracting(false)} style={({ pressed }) => [styles.row, { backgroundColor: pressed || interacting ? tokens.bgHover : 'transparent' }]}>{({ press }) => <><HabitRowLeading habitTitle={props.title} emoji={props.icon ?? null} emojiSize={22} wellSize={46} wellRadius={16} tokens={tokens} monogramColor={tokens.fg3} /><View style={styles.words}>{titleText(press)}{props.detail ? <AppText role="meta" tone="fg2" fit="prose" slot="preview-item-detail">{props.detail}</AppText> : null}{props.meta ? <Text testID="preview-item-meta" style={{ color: tokens.fg2, fontSize: 12 }}>{formatPreviewMeta(props.meta)}</Text> : null}</View></>}</InsetFocusPressable>
}

const styles = StyleSheet.create({
  row: { minHeight: TOUCH_TARGET_MIN, minWidth: 0, marginHorizontal: -8, flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 4 },
  words: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0, gap: 4 },
})
