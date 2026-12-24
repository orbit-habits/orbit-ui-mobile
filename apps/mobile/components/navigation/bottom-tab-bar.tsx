import { TAB_BAR_LABEL_MAX_FONT_SCALE, type TabBarItem, type TabBarProps } from '@orbit/shared/contracts/navigation'
import { DESK_RADIUS, SPACING } from '@orbit/shared/theme'
import { useId, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Portal } from '@rn-primitives/portal'
import { PressScale } from '@/components/motion/press-scale'
import { usePressValue } from '@/components/motion/press-value'
import { PaperScope, usePaperTokens } from '@/components/kit/paper'
import { SIZES } from '@/components/kit/sizes'
import { useScreen } from '@/components/kit/use-screen'
import { useShellContentStyle } from '@/components/shell/shell-side-insets'

const ABOVE_EDGE = { small: 18, phone: 26, least: 4 }

type BottomTabProps = Readonly<Pick<PressableProps, 'onLongPress' | 'onPressOut' | 'onPress' | 'onFocus' | 'onBlur'> & {
  item: TabBarItem
  active: boolean
  focused: boolean
}>

function BottomTab({ item, active, focused, onPressOut, ...handlers }: BottomTabProps) {
  const tokens = usePaperTokens()
  const press = usePressValue()
  return (
    <Pressable {...handlers} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }} testID={`tab-${item.id}-${active ? 'current' : 'inactive'}`}
      onPressIn={press.onPressIn} onPressOut={(event) => { press.onPressOut(); onPressOut?.(event) }} style={styles.tab}>
      <PressScale pressed={press.pressed} disabled={false}>
        {item.icon({ active })}
      </PressScale>
      {active ? <View testID={`tab-dot-${item.id}`} style={[styles.dot, { backgroundColor: tokens.primarySoft }]} /> : null}
      {focused ? <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.focusIndicator, { outlineWidth: 2, outlineStyle: 'solid', outlineColor: tokens.fg1, outlineOffset: -2 }]} /> : null}
    </Pressable>
  )
}

function LargeWord({ word, icon, name }: Readonly<{ word: string; icon: ReactNode; name: string }>) {
  const tokens = usePaperTokens()
  return (
    <Portal name={name}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.viewerFrame]}>
        <View testID="tab-large-content-viewer" accessible={false} accessibilityLabel={word} accessibilityLiveRegion="polite" style={[styles.viewer, { backgroundColor: tokens.bg }]}>
          {icon}
          <Text testID="tab-viewer-label" maxFontSizeMultiplier={0} style={[styles.label, { color: tokens.fg1 }]}>{word}</Text>
        </View>
      </View>
    </Portal>
  )
}

/** The way round the app: four icons, with the create button in their middle. */
export function BottomTabBar({ items, activeId, onSelect, label, create }: Readonly<TabBarProps & { create?: ReactNode }>) {
  const tokens = usePaperTokens()
  const contentStyle = useShellContentStyle(SIZES.bar.side)
  const { small, fontScale } = useScreen()
  const { bottom } = useSafeAreaInsets()
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const viewerId = useId()
  const [previewId, setPreviewId] = useState<string | null>(null)
  const large = fontScale > TAB_BAR_LABEL_MAX_FONT_SCALE
  const preview = items.find((item) => item.id === (previewId ?? (large ? focusedId : null)))
  const middle = Math.ceil(items.length / 2)
  const tab = (item: TabBarItem) => (
    <BottomTab key={item.id} item={item} active={item.id === activeId} focused={focusedId === item.id}
      onLongPress={large ? () => setPreviewId(item.id) : undefined}
      // eslint-disable-next-line local/no-state-on-press -- WHY: the press look runs on a shared value in BottomTab. This state only closes the long press preview, and React skips the render when none is open. https://github.com/thomasluizon/orbit-tickets/issues/2372
      onPressOut={() => setPreviewId(null)}
      onPress={() => onSelect(item.id)} onFocus={() => setFocusedId(item.id)}
      onBlur={() => { setFocusedId(null); setPreviewId(null) }} />
  )
  return (<>
    <View testID="bottom-tab-destinations" accessibilityRole="tablist" accessibilityLabel={label}
      style={[styles.container, { backgroundColor: tokens.bg, paddingBottom: Math.max(ABOVE_EDGE.least, (small ? ABOVE_EDGE.small : ABOVE_EDGE.phone) - bottom) }]}>
      <View testID="bottom-tab-items" style={[styles.items, contentStyle]}>
        <View style={styles.side}>{items.slice(0, middle).map(tab)}</View>
        {create === undefined ? null : <View style={styles.middle}>{create}</View>}
        <View style={styles.side}>{items.slice(middle).map(tab)}</View>
      </View>
    </View>
    {preview ? <PaperScope tone="flip"><LargeWord word={preview.label} icon={preview.icon({ active: preview.id === activeId })} name={viewerId} /></PaperScope> : null}
  </>)
}

const styles = StyleSheet.create({
  container: { width: '100%', paddingTop: SPACING.s8 },
  items: { flexDirection: 'row', alignItems: 'center' },
  side: { flex: 1, flexDirection: 'row' },
  // WHY: the plus takes 22 of the first tab on its right when Orbit sits on it, so the button must stand above the tabs that follow it. https://reactnative.dev/docs/view-style-props#zindex
  middle: { width: SIZES.bar.create, height: SIZES.bar.height, zIndex: 1 },
  tab: { flexGrow: 1, minWidth: 44, minHeight: SIZES.bar.height, alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: 'Geist_500Medium', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  dot: { position: 'absolute', bottom: SIZES.bar.dotBottom, width: 4, height: 4, borderRadius: 2 },
  focusIndicator: { ...StyleSheet.absoluteFill, borderRadius: SIZES.bar.height / 2 },
  viewerFrame: { alignItems: 'center', justifyContent: 'center', padding: SPACING.s16 },
  viewer: { alignItems: 'center', gap: SPACING.s8, padding: SPACING.s24, borderRadius: DESK_RADIUS, maxWidth: '100%' },
})
