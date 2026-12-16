import { useMemo, type Ref } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { PromptSheetProps } from '@orbit/shared/contracts/overlay'
import { ActionRow } from '@/components/ui/action-row'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet, type SheetHandle } from '@/components/ui/sheet'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

const PANEL_MAX_WIDTH = 420

function PromptActions({ primaryLabel, onPrimary, primaryBusy, secondaryLabel, onSecondary, secondaryBusy, tertiaryLabel, onTertiary, notice }: Readonly<Pick<PromptSheetProps, 'primaryLabel' | 'onPrimary' | 'primaryBusy' | 'secondaryLabel' | 'onSecondary' | 'secondaryBusy' | 'tertiaryLabel' | 'onTertiary' | 'notice'>>) {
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

/** A sheet in which Orbit offers one thing: Orbit at 96, a title, one sentence, a filled action and a ghost action under it, all centred on one axis. The header row holds only the close control. */
export function PromptSheet({ title, sentence, orbitState = 'parado', onClose, onAttemptDismiss, children, ref, ...actions }: Readonly<PromptSheetProps & { ref?: Ref<SheetHandle> }>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  const copyStyles = useMemo(() => createCopyStyles(tokens), [tokens])
  return (
    <Sheet ref={ref} open accessibleTitle={title} onClose={onClose} onAttemptDismiss={onAttemptDismiss} actions={<PromptActions {...actions} />}>
      <View testID="prompt-sheet" style={styles.content}>
        <OrbitMascot size={96} state={orbitState} />
        <View style={styles.copy}>
          <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={copyStyles.title}>{title}</Text>
          {sentence ? <Text style={copyStyles.sentence}>{sentence}</Text> : null}
        </View>
        {children}
      </View>
    </Sheet>
  )
}

function createCopyStyles(tokens: AppTokensV2) {
  return StyleSheet.create({
    title: { fontFamily: 'SpaceGrotesk_500Medium', fontSize: 28, lineHeight: 33, textAlign: 'center', color: tokens.fg1 },
    sentence: { fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 24, textAlign: 'center', color: tokens.fg2 },
  })
}

const styles = StyleSheet.create({
  content: { width: '100%', maxWidth: PANEL_MAX_WIDTH, alignSelf: 'center', alignItems: 'center', gap: 12 },
  copy: { alignItems: 'center', gap: 12 },
  stackItem: { width: '100%', maxWidth: PANEL_MAX_WIDTH },
})
