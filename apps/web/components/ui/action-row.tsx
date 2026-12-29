'use client'

import { Children, isValidElement, type ReactNode } from 'react'

const LAST = new Set(['secondary', 'ghost'])

function goesLast(child: ReactNode) {
  return isValidElement<{ variant?: string }>(child) && child.props.variant !== undefined && LAST.has(child.props.variant)
}

/** The ways on, from the left: the main button first, then the others as plain text. */
export function ActionRow({ children, layout = 'wrap' }: Readonly<{ children: ReactNode; align?: 'end' | 'center'; layout?: 'wrap' | 'scroll' }>) {
  const ways = Children.toArray(isFragment(children) ? children.props.children : children)
  return <div data-slot="action-row" data-layout={layout} className="k-ways-row">{[...ways.filter((way) => !goesLast(way)), ...ways.filter(goesLast)]}</div>
}

function isFragment(node: ReactNode): node is React.ReactElement<{ children: ReactNode }> {
  return isValidElement(node) && String(node.type) === 'Symbol(react.fragment)'
}
