import React, { type ReactNode } from 'react'
import { View } from 'react-native'

/** A list of settings: its rows stand on open paper, with nothing between them. */
export function SettingsGroup({ children }: Readonly<{ children: ReactNode }>) {
  const items = React.Children.toArray(children).filter(React.isValidElement)
  return <View>{items.map((child) => <View key={child.key} collapsable={false}>{child}</View>)}</View>
}
