import type { Ref } from 'react'
import { FlatList, type LayoutChangeEvent, type ListRenderItem, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native'
import { KeyboardAwareFlatList } from '@/components/ui/keyboard-aware-scroll-view'

const FIRST_ROWS = 12
const WINDOW_SCREENS = 5
const NEAR_END_SCREENS = 1.5
const WHOLE = ['page'] as const
const wholeKey = (key: string) => key

/**
 * A scroller for content that holds `LongRows`. Its whole content is one cell of a list.
 * WHY: a list draws only the rows near the screen when another list holds it, and draws every row when a plain scroll view holds it. https://github.com/facebook/react-native/blob/v0.88.1/packages/virtualized-lists/Lists/VirtualizedList.js#L879
 */
export function LongScroll({ children, ref, onScroll, onScrollBeginDrag, onLayout, style, contentContainerStyle }: Readonly<{
  children: React.ReactElement
  ref?: Ref<FlatList<string>>
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void
  onScrollBeginDrag?: () => void
  onLayout?: (event: LayoutChangeEvent) => void
  style?: StyleProp<ViewStyle>
  contentContainerStyle?: StyleProp<ViewStyle>
}>) {
  return <KeyboardAwareFlatList<string> ref={ref} data={WHOLE} keyExtractor={wholeKey} renderItem={() => children} onScroll={onScroll} onScrollBeginDrag={onScrollBeginDrag} onLayout={onLayout} scrollEventThrottle={16}
    removeClippedSubviews={false} style={style} contentContainerStyle={contentContainerStyle} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} />
}

/** Rows of any number inside a `LongScroll` or a `PageScreen long`: only the rows near the screen exist. Keep the identity of `rows` and `renderRow` while the content stays the same. `onNearEnd` runs when a person nears the last row. */
export function LongRows<Row>({ rows, keyOf, renderRow, label, testID, onNearEnd }: Readonly<{
  rows: readonly Row[]
  keyOf: (row: Row) => string
  renderRow: ListRenderItem<Row>
  label?: string
  testID?: string
  onNearEnd?: () => void
}>) {
  return <FlatList accessibilityLabel={label} testID={testID} data={rows} keyExtractor={keyOf} renderItem={renderRow} scrollEnabled={false} onEndReached={onNearEnd} onEndReachedThreshold={NEAR_END_SCREENS}
    initialNumToRender={FIRST_ROWS} maxToRenderPerBatch={FIRST_ROWS} windowSize={WINDOW_SCREENS} removeClippedSubviews={false} />
}
