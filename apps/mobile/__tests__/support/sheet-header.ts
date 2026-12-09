import type { ReactElement } from 'react'
import { experimental_LayoutConformance } from 'react-native'

/** Reads the header View of a `TrueSheet` through the one layout conformance element that `Sheet` puts above it. */
export function sheetHeaderView(header: ReactElement<any>): ReactElement<any> {
  return header.type === experimental_LayoutConformance ? header.props.children : header
}
