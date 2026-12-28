import type { ComponentProps, ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { FlowTopProps, TopBarProps } from '@orbit/shared/contracts/kit'
import { ArrowLeft, X } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'

function TopLine({ children }: Readonly<{ children: ReactNode }>) {
  const { small, inset } = useScreen()
  const side = small ? SIZES.top.sideSmall : SIZES.top.side
  return <View style={[styles.top, { minHeight: small ? SIZES.top.heightSmall : SIZES.top.height, paddingLeft: side + inset.left, paddingRight: side + inset.right }]}>{children}</View>
}

/** A round button of 44 points that has only its icon. */
export function TopTool({ label, onPress, children, ...rest }: Readonly<Omit<ComponentProps<typeof Press>, 'accessibilityLabel' | 'onPress' | 'children'> & { label: string; onPress?: () => void; children: ReactNode }>) {
  return <Press pressScale={0.86} {...rest} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.tool}>{children}</Press>
}

/** The top of a page that opens from another one, or of a tab: its views at the left and its tools at the right. */
export function TopBar({ onBack, backLabel, onClose, closeLabel, views, title, name, tools }: Readonly<TopBarProps>) {
  const tokens = usePaperTokens()
  return (
    <TopLine>
      {onBack ? <TopTool label={backLabel ?? ''} onPress={onBack}><ArrowLeft size={24} strokeWidth={2} color={tokens.fg1} /></TopTool> : null}
      {onClose ? <TopTool label={closeLabel ?? ''} onPress={onClose}><X size={24} strokeWidth={2} color={tokens.fg1} /></TopTool> : null}
      {views || title ? <View style={styles.views}>{views ?? <Text data-fit="label" accessibilityLiveRegion="polite" maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.section, { color: tokens.fg1 }]}>{title}</Text>}</View> : name ?? <View style={styles.gap} />}
      {tools}
    </TopLine>
  )
}

/** The top of a flow: the way back, a point for each step and the way out. */
export function FlowTop({ position, total, progressLabel, onBack, backLabel, onClose, closeLabel }: Readonly<FlowTopProps>) {
  const tokens = usePaperTokens()
  return (
    <TopLine>
      {onBack ? <TopTool label={backLabel} onPress={onBack}><ArrowLeft size={24} strokeWidth={2} color={tokens.fg1} /></TopTool> : <View style={styles.tool} />}
      <View accessible accessibilityRole="progressbar" accessibilityLabel={progressLabel} style={styles.steps}>
        {total > 1 ? Array.from({ length: total }, (_, step) => <View key={step} style={[styles.step, step === position - 1 ? styles.now : null, { backgroundColor: step < position ? tokens.fg1 : tokens.trackEmpty }]} />) : null}
      </View>
      {onClose ? <TopTool label={closeLabel} onPress={onClose}><X size={24} strokeWidth={2} color={tokens.fg1} /></TopTool> : <View style={styles.tool} />}
    </TopLine>
  )
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIZES.top.side },
  views: { flex: 1, minWidth: 0, paddingLeft: SIZES.top.views },
  gap: { flex: 1 },
  tool: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  steps: { flex: 1, flexDirection: 'row', justifyContent: 'center', gap: SIZES.top.step },
  step: { width: 6, height: 6, borderRadius: 3 },
  now: { width: 20 },
})
