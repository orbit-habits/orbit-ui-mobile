'use client'

import { Children, cloneElement, Fragment, isValidElement, type ReactNode } from 'react'
import { IconButton } from '@/components/ui/icon-button'

const LAST = new Set(['secondary', 'ghost'])

function goesLast(child: ReactNode) {
  return isValidElement<{ variant?: string }>(child) && child.props.variant !== undefined && LAST.has(child.props.variant)
}

function isFragment(node: ReactNode): node is React.ReactElement<{ children: ReactNode }> {
  return isValidElement(node) && (node.type === Fragment || String(node.type) === 'Symbol(react.fragment)')
}

function flatten(children: ReactNode, prefix = ''): ReactNode[] {
  return Children.toArray(children).flatMap((child) => {
    if (isFragment(child)) return flatten(child.props.children, `${prefix}${String(child.key)}/`)
    return [prefix && isValidElement(child) ? cloneElement(child, { key: `${prefix}${String(child.key)}` }) : child]
  })
}

function atTextEdge(ways: ReactNode[]): ReactNode[] {
  const [first, ...rest] = ways
  if (!isValidElement<{ edge?: 'start' }>(first) || first.type !== IconButton || first.props.edge !== undefined) return ways
  return [cloneElement(first, { edge: 'start' }), ...rest]
}

/** The ways on, from the left: the main button first, then the others as plain text. */
export function ActionRow({ children, layout = 'wrap' }: Readonly<{ children: ReactNode; align?: 'end' | 'center'; layout?: 'wrap' | 'scroll' }>) {
  const ways = flatten(children)
  return <div data-slot="action-row" data-layout={layout} className="k-ways-row">{atTextEdge([...ways.filter((way) => !goesLast(way)), ...ways.filter(goesLast)])}</div>
}
