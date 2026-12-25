import React from 'react'
import type { FlatListProps, View as NativeView } from 'react-native'

/** The list of the test renderer draws no row, so a test of the rows puts this one in its place. */
export const renderedFlatList = (View: typeof NativeView) => function RenderedFlatList<Item>({ data, renderItem, keyExtractor, ListFooterComponent, contentContainerStyle, ...props }: FlatListProps<Item>) {
  const separators = { highlight: () => {}, unhighlight: () => {}, updateProps: () => {} }
  return <View {...props}><View style={contentContainerStyle}>
    {Array.from(data ?? []).map((item, index) => <React.Fragment key={keyExtractor?.(item, index) ?? index}>{renderItem?.({ item, index, separators })}</React.Fragment>)}
    {React.isValidElement(ListFooterComponent) ? ListFooterComponent : null}
  </View></View>
}
