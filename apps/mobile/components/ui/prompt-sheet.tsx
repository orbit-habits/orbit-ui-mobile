import { useEffect, useState, type Ref } from 'react'
import { AccessibilityInfo, StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { promptSheetOrbit, type PromptSheetProps } from '@orbit/shared/contracts/overlay'
import { PADDING } from '@orbit/shared/theme'
import { ActionRow } from '@/components/ui/action-row'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet, type SheetHandle } from '@/components/ui/sheet'
import { PromptContentHeightContext } from '@/components/ui/sheet-content-budget'
import { Text } from '@/components/ui/text'

const PANEL_MAX_WIDTH = 420

/** The button stack of a prompt sheet: a notice, then a filled action, a ghost action and a quiet one, all of one width on the centre line. */
export function PromptActions({ primaryLabel, onPrimary, primaryBusy, secondaryLabel, onSecondary, secondaryBusy, tertiaryLabel, onTertiary, notice }: Readonly<Pick<PromptSheetProps, 'primaryLabel' | 'onPrimary' | 'primaryBusy' | 'secondaryLabel' | 'onSecondary' | 'secondaryBusy' | 'tertiaryLabel' | 'onTertiary' | 'notice'>>) {
  return (
    <>
      {notice}
      <ActionRow align="center">
        <View style={styles.stackItem}><PillButton size="sm" matchedWidth loading={primaryBusy} disabled={primaryBusy} onClick={onPrimary}>{primaryLabel}</PillButton></View>
        {secondaryLabel && onSecondary ? <View style={styles.stackItem}><PillButton size="sm" variant="ghost" matchedWidth loading={secondaryBusy} disabled={secondaryBusy} onClick={onSecondary}>{secondaryLabel}</PillButton></View> : null}
        {tertiaryLabel && onTertiary ? <View style={styles.stackItem}><PillButton size="sm" variant="ghost" quiet matchedWidth onClick={onTertiary}>{tertiaryLabel}</PillButton></View> : null}
      </ActionRow>
    </>
  )
}

/** A sheet in which Orbit offers one thing: Orbit at 96 (48 in a short window, and in the header row when extra content shares a window 700 or less tall), a title, one sentence, a filled action and a ghost action under it, all centred on one axis. The header row holds only the close control. */
export function PromptSheet({ title, sentence, sentenceError, orbitState = 'parado', onClose, onAttemptDismiss, children, ref, ...actions }: Readonly<PromptSheetProps & { ref?: Ref<SheetHandle> }>) {
  const insets = useSafeAreaInsets()
  const hasExtraContent = children != null
  const windowHeight = useWindowDimensions().height
  const { size, inHeader } = promptSheetOrbit(hasExtraContent ? windowHeight - insets.top - insets.bottom : windowHeight, hasExtraContent)
  const shortWindow = size === 48
  const contentStyle = StyleSheet.flatten<ViewStyle>([styles.content, shortWindow && styles.shortContent, inHeader && styles.headerContent])
  const [layoutHeight, setLayoutHeight] = useState<number | null>(null)
  const contentHeight = layoutHeight == null ? null : layoutHeight + Number(contentStyle.marginTop ?? 0) + Number(contentStyle.marginBottom ?? 0)
  useEffect(() => { if (sentenceError) AccessibilityInfo.announceForAccessibility(sentenceError) }, [sentenceError])
  return (
    <Sheet ref={ref} open accessibleTitle={title} onClose={onClose} onAttemptDismiss={onAttemptDismiss} headerAccessory={inHeader ? <View testID="prompt-sheet-header-orbit" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.headerOrbit, { left: insets.left, right: insets.right }]}><OrbitMascot size={size} state={orbitState} /></View> : undefined} actions={<PromptActions {...actions} />}>
      <PromptContentHeightContext value={contentHeight}>
      <View testID="prompt-sheet" onLayout={(event) => setLayoutHeight(event.nativeEvent.layout.height)} style={contentStyle}>
        {inHeader ? null : <OrbitMascot size={size} state={orbitState} />}
        <View style={[styles.copy, shortWindow && styles.shortCopy]}>
          <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" role="h1" fit="prose" align="center">{title}</Text>
          {sentenceError ? <Text role="body" tone="statusBadText" fit="prose" align="center" accessibilityRole="alert" accessibilityLiveRegion="polite">{sentenceError}</Text> : sentence ? <Text role="body" tone="fg2" fit="prose" align="center">{sentence}</Text> : null}
        </View>
        {children}
      </View>
      </PromptContentHeightContext>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: PANEL_MAX_WIDTH, alignSelf: 'center', alignItems: 'center', gap: 12 },
  shortContent: { gap: 8, marginTop: -PADDING.sheetTop, marginBottom: -16 },
  headerContent: { marginBottom: -24 },
  copy: { alignItems: 'center', gap: 12 },
  shortCopy: { gap: 8 },
  headerOrbit: { position: 'absolute', top: PADDING.sheetHeaderTop, height: 48, alignItems: 'center', justifyContent: 'center' },
  stackItem: { width: '100%', maxWidth: PANEL_MAX_WIDTH },
})
