import { SelectionIndicator, type SelectionBounds } from '@/components/ui/selection-indicator'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { INTERACTION_FILL_CLEARANCE, SPACING, SHELL_CONTENT_MAX_WIDTH, TAB_BAR_MIN_HEIGHT } from '@orbit/shared/theme'
import { TAB_BAR_LABEL_MAX_FONT_SCALE, type TabBarItem, type TabBarProps } from '@orbit/shared/contracts/navigation'
import { useId, useState } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions, type PressableProps } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useShellContentStyle } from '@/components/shell/shell-side-insets'
import { Portal } from '@rn-primitives/portal'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const AnimatedView = Animated.createAnimatedComponent(View)

type BottomTabProps = Readonly<Pick<PressableProps, 'onLayout' | 'onHoverIn' | 'onHoverOut' | 'onLongPress' | 'onPressOut' | 'onPress' | 'onFocus' | 'onBlur'> & {
  item: TabBarItem
  active: boolean
  hovered: boolean
  focused: boolean
  tokens: AppTokensV2
}>

function BottomTab({ item, active, hovered, focused, tokens, onPressOut, ...handlers }: BottomTabProps) {
  const press = usePressValue()
  const indicatorStyle = useAnimatedStyle(() => ({ backgroundColor: hovered || press.pressed.value ? tokens.bgHover : 'transparent' }))
  return <Pressable {...handlers} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }} testID={`tab-${item.id}-${active ? 'current' : 'inactive'}`}
    onPressIn={press.onPressIn} onPressOut={(event) => { press.onPressOut(); onPressOut?.(event) }} style={styles.tab}>
    {item.icon ? <AnimatedView testID={`tab-indicator-${item.id}`} style={[styles.indicator, indicatorStyle]}><PressScale pressed={press.pressed} disabled={false}>{item.icon({ active })}</PressScale></AnimatedView> : null}
    <PressScale pressed={press.pressed} disabled={false} style={styles.labelLayer}><Text maxFontSizeMultiplier={TAB_BAR_LABEL_MAX_FONT_SCALE} style={[styles.label, { color: active ? tokens.primarySoft : tokens.fg3 }]}>{item.label}</Text></PressScale>
    {focused ? <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.focusIndicator, { outlineWidth: 2, outlineStyle: 'solid', outlineColor: tokens.primary, outlineOffset: -2 }]} /> : null}
  </Pressable>
}

export function BottomTabBar({ items, activeId, onSelect, label }: Readonly<TabBarProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const contentStyle = useShellContentStyle()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const { fontScale } = useWindowDimensions()
  const viewerId = useId()
  const [previewId, setPreviewId] = useState<string | null>(null)
  const visiblePreviewId = previewId ?? (fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE ? focusedId : null)
  const preview = items.find((item) => item.id === visiblePreviewId)
  const [tabBounds, setTabBounds] = useState<Record<string, SelectionBounds>>({})
  const activeBounds = tabBounds[activeId]
  const indicatorBounds = activeBounds ? { x: activeBounds.x + (activeBounds.width - 56) / 2, y: SPACING.s12, width: 56, height: 32 } : undefined
  const activeIndex = items.findIndex((item) => item.id === activeId)
  return (<>
    <View testID="bottom-tab-destinations" accessibilityRole="tablist" accessibilityLabel={label} style={[styles.container, { backgroundColor: tokens.bg, borderTopColor: tokens.hairline }]}>
      <View testID="bottom-tab-items" style={[styles.items, contentStyle]}>
      <SelectionIndicator bounds={indicatorBounds} color={tokens.bgHover} radius={999} />
      {items.map((item, index) => {
        const active = index === activeIndex
        return (
          <BottomTab key={item.id} item={item} active={active} hovered={hoveredId === item.id} focused={focusedId === item.id} tokens={tokens}
            onLayout={(event) => { const bounds = event.nativeEvent.layout; setTabBounds((previous) => JSON.stringify(previous[item.id]) === JSON.stringify(bounds) ? previous : { ...previous, [item.id]: bounds }) }}
            onHoverIn={() => setHoveredId(item.id)} onHoverOut={() => setHoveredId(null)}
            onLongPress={fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE ? () => setPreviewId(item.id) : undefined}
            // eslint-disable-next-line local/no-state-on-press -- WHY: the press look runs on a shared value in BottomTab; Pressable has no onLongPressOut, so onPressOut closes an open long-press preview (0 renders on a normal press). https://github.com/thomasluizon/orbit-tickets/issues/2372
            onPressOut={previewId === item.id ? () => setPreviewId(null) : undefined}
            onPress={() => onSelect(item.id)} onFocus={() => setFocusedId(item.id)}
            onBlur={() => { setFocusedId(null); setPreviewId(null) }} />
        )
      })}
      </View>
    </View>
    {preview ? <Portal name={viewerId}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.viewerFrame]}>
        <View testID="tab-large-content-viewer" accessible={false} accessibilityLabel={preview.label} accessibilityLiveRegion="polite"
          style={[styles.viewer, { backgroundColor: tokens.bg, borderColor: tokens.hairline }]}>
          {preview.icon ? <View testID="tab-viewer-icon" style={{ width: 24 * fontScale, height: 24 * fontScale, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ transform: [{ scale: fontScale }] }}>{preview.icon({ active: preview.id === activeId })}</View>
          </View> : null}
          <Text testID="tab-viewer-label" maxFontSizeMultiplier={0} style={[styles.label, { color: tokens.fg1 }]}>{preview.label}</Text>
        </View>
      </View>
    </Portal> : null}
  </>)
}

const styles = StyleSheet.create({
  container: { minHeight: TAB_BAR_MIN_HEIGHT, borderTopWidth: 1, width: '100%' },
  items: { alignItems: 'stretch', alignSelf: 'center', flexDirection: 'row', flexWrap: 'nowrap', width: '100%', maxWidth: SHELL_CONTENT_MAX_WIDTH },
  tab: { borderRadius: 999, alignItems: 'center', flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 4, minHeight: 48, justifyContent: 'flex-start', paddingVertical: SPACING.s12 },
  indicator: { width: 56, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden' },
  focusIndicator: { position: 'absolute', top: INTERACTION_FILL_CLEARANCE, bottom: INTERACTION_FILL_CLEARANCE, left: INTERACTION_FILL_CLEARANCE, right: INTERACTION_FILL_CLEARANCE, borderRadius: 999 },
  viewerFrame: { alignItems: 'center', justifyContent: 'center', padding: SPACING.s16 },
  viewer: { alignItems: 'center', gap: SPACING.s12, padding: SPACING.s24, borderRadius: 20, borderWidth: 1, maxWidth: '100%' },
  label: { fontFamily: 'Geist_500Medium', fontSize: 12, lineHeight: 16, maxWidth: '100%', textAlign: 'center' },
  labelLayer: { maxWidth: '100%' },
})
