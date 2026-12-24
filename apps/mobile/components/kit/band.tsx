import type { ReactNode, Ref } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { BandProps } from '@orbit/shared/contracts/kit'
import { kitType } from '@/lib/theme'
import { PaperScope, usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'

function BandPaper({ onPress, testID, children }: Readonly<{ onPress?: () => void; testID?: string; children: ReactNode }>) {
  const tokens = usePaperTokens()
  const { left, right } = useScreen()
  const anchor = useSceneAnchor('band')
  const paper = [styles.band, { marginLeft: -left, marginRight: -right, paddingLeft: left, paddingRight: right, backgroundColor: tokens.bg }]
  if (onPress) return <Press ref={anchor} testID={testID} collapsable={false} pressScale={0.98} accessibilityRole="button" onPress={onPress} style={paper}>{children}</Press>
  return <View ref={anchor} testID={testID} collapsable={false} style={paper}>{children}</View>
}

function BandWords({ note, title, before }: Readonly<Pick<BandProps, 'note' | 'title' | 'before'>>) {
  const tokens = usePaperTokens()
  return <>
    {note ? <Text style={[kitType.note, { color: tokens.fg1 }]}>{note}</Text> : null}
    {before ? <Text style={[kitType.value, styles.before, { color: tokens.fg1 }]}>{before}</Text> : null}
    {title ? <Text style={[kitType.bandTitle, { color: tokens.fg1 }]}>{title}</Text> : null}
  </>
}

/** A band crosses the full width of the paper, for the one thing that waits. */
export function Band({ children, ways, waysRef, waysTestID, onPress, testID, ...words }: Readonly<BandProps & { testID?: string; waysRef?: Ref<View>; waysTestID?: string }>) {
  return (
    <PaperScope tone="moment">
      <BandPaper onPress={onPress} testID={testID}>
        <BandWords {...words} />
        {children}
        {ways ? <View ref={waysRef} collapsable={false} testID={waysTestID} style={styles.ways}>{ways}</View> : null}
      </BandPaper>
    </PaperScope>
  )
}

const styles = StyleSheet.create({
  band: { gap: SIZES.band.gap, marginVertical: SIZES.band.block, paddingTop: SIZES.band.block, paddingBottom: SIZES.band.bottom },
  before: { textDecorationLine: 'line-through', opacity: 0.85 },
  ways: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SIZES.band.ways, marginTop: SIZES.ways.row },
})
