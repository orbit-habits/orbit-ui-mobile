import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { OptionGridProps, OptionTile } from '@orbit/shared/contracts/kit'
import { Check } from '@/components/ui/icons'
import { KIT_FONT_SCALE, kitType } from '@/lib/theme'
import { usePaperTokens } from './paper'
import { Press } from './press'
import { useSceneAnchor } from './scene-slot'
import { SIZES } from './sizes'
import { useScreen } from './use-screen'

const { gap, least } = SIZES.tile

function Tile({ option: { label, icon: Drawn, value }, index, width, onOpen }: Readonly<{ option: OptionTile; index: number; width: number; onOpen: () => void }>) {
  const tokens = usePaperTokens()
  const anchor = useSceneAnchor('answer', index)
  const { small } = useScreen()
  return (
    <Press ref={anchor} collapsable={false} accessibilityRole="button" accessibilityLabel={[label, value].filter(Boolean).join(', ')} onPress={onOpen} style={[styles.tile, small ? styles.small : null, { width, backgroundColor: tokens.bgElev2 }]}>
      <View>
        <Drawn size={24} strokeWidth={1.8} color={tokens.fg1} />
        {value ? <View style={[styles.mark, { backgroundColor: tokens.primary }]}><Check size={16} strokeWidth={3} color={tokens.fgOnPrimary} /></View> : null}
      </View>
      <Text maxFontSizeMultiplier={KIT_FONT_SCALE} style={[kitType.tile, { color: tokens.fg1 }]}>{label}</Text>
    </Press>
  )
}

/** A grid of icons with one or two words under each. A mark shows an option that already has a value. */
export function OptionGrid<Id extends string>({ label, options, onOpen }: Readonly<OptionGridProps<Id>>) {
  const { width: screen, left, right } = useScreen()
  const [measured, setRoom] = useState(0)
  const room = measured || Math.max(0, screen - left - right)
  const columns = Math.max(1, Math.floor((room + gap) / (least + gap)))
  const width = Math.floor((room - gap * (columns - 1)) / columns)
  return (
    <View accessibilityLabel={label} style={styles.grid} onLayout={(event) => setRoom(event.nativeEvent.layout.width)}>
      {room > 0 ? options.map((option, index) => <Tile key={option.id} option={option} index={index} width={width} onOpen={() => onOpen(option.id)} />) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap },
  tile: { minHeight: SIZES.tile.height, alignItems: 'center', justifyContent: 'center', gap, paddingVertical: SIZES.tile.block, paddingHorizontal: SIZES.tile.side, borderRadius: SIZES.tile.radius },
  small: { minHeight: SIZES.tile.heightSmall, gap: 4, paddingVertical: 4 },
  mark: { position: 'absolute', right: -12, top: -8, width: SIZES.tile.mark, height: SIZES.tile.mark, borderRadius: SIZES.tile.mark / 2, alignItems: 'center', justifyContent: 'center' },
})
