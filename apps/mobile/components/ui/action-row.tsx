import { Children, createContext, Fragment, isValidElement, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { TOUCH_TARGET_MIN, SMALL_PILL_VISIBLE_MIN } from '@orbit/shared/theme'
import { SIZES } from '@/components/kit/sizes'

const hitPadding = (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2

export const ActionRowContext = createContext(false)

const LAST = new Set(['secondary', 'ghost'])

function goesLast(child: ReactNode) {
  return isValidElement<{ variant?: string }>(child) && child.props.variant !== undefined && LAST.has(child.props.variant)
}

function isFragment(node: ReactNode): node is React.ReactElement<{ children: ReactNode }> {
  return isValidElement(node) && node.type === Fragment
}

/** The ways on, from the left: the main button first, then the others as plain text. */
export function ActionRow({ children, layout = 'wrap' }: Readonly<{ children: ReactNode; align?: 'end' | 'center'; layout?: 'wrap' | 'scroll' }>) {
  const ways = Children.toArray(isFragment(children) ? children.props.children : children)
  return <ActionRowContext value>
    <View testID="action-row" hitSlop={{ left: hitPadding, right: hitPadding }} style={[styles.row, layout === 'scroll' && styles.scroll]}>{[...ways.filter((way) => !goesLast(way)), ...ways.filter(goesLast)]}</View>
  </ActionRowContext>
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: SIZES.ways.column, rowGap: SIZES.ways.row, paddingVertical: hitPadding, marginVertical: -hitPadding, minWidth: 0, maxWidth: '100%', width: '100%' },
  scroll: { flexWrap: 'nowrap' },
})
